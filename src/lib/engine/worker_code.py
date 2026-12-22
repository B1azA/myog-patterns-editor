"""Python bridge executed inside Pyodide by the editor worker.

The browser owns the editable project state.  Every request sends a plain JSON
project snapshot and receives plain JSON results; no Python objects survive
between calls.
"""

from __future__ import annotations

import json
import math
import re
import warnings

import numpy as np

import myog_patterns as mp


class EditorError(Exception):
    def __init__(self, message: str, *, path: str | None = None, code: str = "error"):
        super().__init__(message)
        self.message = message
        self.path = path
        self.code = code


def _sub(path: str, suffix: str | None) -> str:
    if not suffix:
        return path
    return f"{path}.{suffix}" if path else suffix


def _nonempty(value) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _label(value) -> str | None:
    return _nonempty(value)


def _num_expr(value, scope, path: str, *, length: bool = False, default=None, name: str | None = None):
    """Evaluate one editor numeric expression; lengths return canonical millimetres."""
    if value is None or (isinstance(value, str) and not value.strip()):
        if default is None:
            label = name or path
            raise EditorError(f"{label} is required", path=path, code="expression")
        value = default
    try:
        number = mp.evaluate_expression(value, scope)
    except mp.ExpressionError as exc:
        raise EditorError(str(exc), path=path, code="expression") from None
    if length:
        return float(mp.to_mm(number))
    return float(number)


def _optional_num_expr(value, scope, path: str, *, length: bool = False):
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    return _num_expr(value, scope, path, length=length)


def _int_field(value, path: str, *, minimum: int = 0) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise EditorError("Must be an integer >= " + str(minimum), path=path, code="validation")
    return value


def _evaluate_variables(defs, base=None, scope_name: str = "variables"):
    mapping = {}
    for index, item in enumerate(defs or []):
        name = str(item.get("name", "")).strip()
        if not name:
            raise EditorError("Variable name must not be empty", path=f"{scope_name}[{index}].name", code="expression")
        if name in mapping:
            raise EditorError(f"Duplicate variable name {name!r}", path=f"{scope_name}[{index}].name", code="expression")
        mapping[name] = item.get("expression", "")
    try:
        return mp.evaluate_variables(mapping, base=base)
    except mp.ExpressionError as exc:
        variable = getattr(exc, "variable", None)
        path = scope_name
        if variable:
            for index, item in enumerate(defs or []):
                if str(item.get("name", "")).strip() == variable:
                    path = f"{scope_name}[{index}]"
                    break
        raise EditorError(str(exc), path=path, code="expression") from None


def _skip_ws(text: str, index: int) -> int:
    while index < len(text) and text[index].isspace():
        index += 1
    return index


def _read_quoted(text: str, index: int, path: str) -> tuple[str, int]:
    quote = text[index]
    out: list[str] = []
    index += 1
    while index < len(text):
        char = text[index]
        if char == "\\" and index + 1 < len(text):
            out.append(text[index + 1])
            index += 2
            continue
        if char == quote:
            return "".join(out), index + 1
        out.append(char)
        index += 1
    raise EditorError("Unterminated quoted text in expression", path=path, code="expression")


def _find_matching(text: str, start: int, opener: str, closer: str, path: str) -> int:
    depth = 0
    index = start
    while index < len(text):
        char = text[index]
        if char in ("'", '"'):
            try:
                _, index = _read_quoted(text, index, path)
            except EditorError:
                raise
            continue
        if char == opener:
            depth += 1
        elif char == closer:
            depth -= 1
            if depth == 0:
                return index
        index += 1
    raise EditorError(f"Missing closing {closer!r} in expression", path=path, code="expression")


def _split_call_args(content: str, path: str) -> list[str]:
    parts: list[str] = []
    current: list[str] = []
    depth = 0
    index = 0
    while index < len(content):
        char = content[index]
        if char in ("'", '"'):
            _, end = _read_quoted(content, index, path)
            current.append(content[index:end])
            index = end
            continue
        if char in "([":
            depth += 1
        elif char in ")]":
            depth -= 1
        if char == "," and depth == 0:
            parts.append("".join(current))
            current = []
            index += 1
            continue
        current.append(char)
        index += 1
    parts.append("".join(current))
    return parts


def _literal_call_arg(raw: str, path: str) -> str:
    text = raw.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in ("'", '"'):
        value, end = _read_quoted(text, 0, path)
        if _skip_ws(text, end) != len(text):
            raise EditorError("Unexpected text after quoted argument in length expression", path=path, code="expression")
        return value.strip()
    return text


class _ExpressionTranslator:
    """Translate editor-only point references and piece length calls into arithmetic tokens."""

    def __init__(self, ctx: "_ProjectEvaluator", piece: dict, path: str, scope: dict):
        self.ctx = ctx
        self.piece = piece
        self.path = path
        self.text = ""
        prefix = "_myog_ref_"
        suffix = 1
        while any(str(key).startswith(prefix) for key in scope):
            prefix = f"_myog_ref{suffix}_"
            suffix += 1
        self.prefix = prefix
        self.counter = 0
        self.dependencies: list[tuple[str, tuple]] = []
        self.labels: dict[str, str] = {}

    def _token(self, kind: str, data: tuple, label: str) -> str:
        token = f"{self.prefix}{self.counter}"
        self.counter += 1
        self.dependencies.append((token, (kind, *data)))
        self.labels[token] = label
        return token

    def _read_axis(self, index: int) -> tuple[str, int]:
        text = self.text
        j = _skip_ws(text, index)
        if j >= len(text) or text[j] != ".":
            raise EditorError("Point reference must use .x or .y", path=self.path, code="expression")
        j = _skip_ws(text, j + 1)
        start = j
        while j < len(text) and (text[j].isalnum() or text[j] == "_"):
            j += 1
        axis = text[start:j]
        if axis.lower() not in ("x", "y"):
            detail = f"got .{axis}" if axis else "missing axis"
            raise EditorError(f"Point reference must use .x or .y ({detail})", path=self.path, code="expression")
        return axis.lower(), j

    def _piece(self, name: str):
        target = self.ctx.find_piece_by_name(name)
        if target is None:
            raise EditorError(f"Unknown piece {name!r} in expression", path=self.path, code="expression")
        return target

    def _point_ref(self, index: int, explicit_piece: str | None, source_name: str) -> tuple[str, int]:
        text = self.text
        end = _find_matching(text, index, "[", "]", self.path)
        raw_name = text[index + 1 : end].strip()
        if len(raw_name) >= 2 and raw_name[0] == raw_name[-1] and raw_name[0] in ("'", '"'):
            point_name, _ = _read_quoted(raw_name, 0, self.path)
        else:
            point_name = raw_name
        if not point_name:
            raise EditorError("Point reference needs a point name inside [...]", path=self.path, code="expression")
        axis, after_axis = self._read_axis(end + 1)
        if explicit_piece is None:
            target = self.piece
            label = f"[{point_name}].{axis}"
        else:
            target = self._piece(explicit_piece)
            label = f"{source_name}[{point_name}].{axis}"
        token = self._token("point", (target, point_name, axis, label), label)
        return token, after_axis

    def _length_call(self, explicit_piece: str | None, args: list[str], source_name: str | None) -> str:
        if len(args) != 3:
            raise EditorError(
                "Piece length needs exactly three arguments: (point1, point2, edge)",
                path=self.path,
                code="expression",
            )
        point_a = _literal_call_arg(args[0], self.path)
        point_b = _literal_call_arg(args[1], self.path)
        edge = _literal_call_arg(args[2], self.path)
        if not point_a or not point_b:
            raise EditorError("Piece length point names must not be empty", path=self.path, code="expression")
        if not edge:
            raise EditorError("Piece length edge name must not be empty", path=self.path, code="expression")
        if explicit_piece is None:
            target = self.piece
            label = f"({point_a}, {point_b}, {edge})"
        else:
            target = self._piece(explicit_piece)
            label = f"{source_name}({point_a}, {point_b}, {edge})"
        return self._token("length", (self.piece, target, point_a, point_b, edge, label), label)

    def translate(self, text: str) -> str:
        self.text = text
        out: list[str] = []
        index = 0
        length = len(text)
        while index < length:
            char = text[index]
            if char in ("'", '"'):
                name, after_quote = _read_quoted(text, index, self.path)
                source_name = text[index:after_quote]
                j = _skip_ws(text, after_quote)
                if j < length and text[j] == "[":
                    token, index = self._point_ref(j, name, source_name)
                    out.append(token)
                    continue
                if j < length and text[j] == "(":
                    end = _find_matching(text, j, "(", ")", self.path)
                    args = _split_call_args(text[j + 1 : end], self.path)
                    out.append(self._length_call(name, args, source_name))
                    index = end + 1
                    continue
                raise EditorError(
                    "A quoted piece name must be followed by [point].x/.y or (point1, point2, edge)",
                    path=self.path,
                    code="expression",
                )
            if char == "[":
                token, index = self._point_ref(index, None, "")
                out.append(token)
                continue
            if char == "(":
                prev_index = index - 1
                while prev_index >= 0 and text[prev_index].isspace():
                    prev_index -= 1
                prev = text[prev_index] if prev_index >= 0 else ""
                can_be_call = not prev or not (prev.isalnum() or prev == "_" or prev in ")].")
                if can_be_call:
                    end = _find_matching(text, index, "(", ")", self.path)
                    args = _split_call_args(text[index + 1 : end], self.path)
                    if len(args) == 3:
                        out.append(self._length_call(None, args, None))
                        index = end + 1
                        continue
                    if len(args) > 3:
                        raise EditorError(
                            "Piece length needs exactly three arguments: (point1, point2, edge)",
                            path=self.path,
                            code="expression",
                        )
            out.append(char)
            index += 1
        return "".join(out)


class _ProjectEvaluator:
    """Evaluate project expressions with cross-piece point and length references."""

    def __init__(self, project: dict, global_scope: dict):
        self.project = project
        self.unit = project["unit"]
        self.global_scope = global_scope
        self.pieces = list(project.get("pieces", []))
        self.pieces_by_id = {piece.get("id"): piece for piece in self.pieces}
        self.pieces_by_name: dict[str, list[dict]] = {}
        for piece in self.pieces:
            raw_name = piece.get("name", "")
            name = str(raw_name).strip() if isinstance(raw_name, str) else ""
            if name:
                self.pieces_by_name.setdefault(name, []).append(piece)
        self.point_memo: dict[tuple, float] = {}
        self.point_visiting: list[tuple] = []
        self.point_labels: dict[tuple, str] = {}
        self.final_results: dict[object, tuple[object, dict]] = {}
        self.building_final: list[tuple[object, dict]] = []
        self.shape_results: dict[object, tuple[object, dict]] = {}
        self.building_shape: list[tuple[object, dict]] = []

    def find_piece_by_name(self, name: str) -> dict | None:
        candidates = self.pieces_by_name.get(name) or self.pieces_by_name.get(name.strip()) or []
        if not candidates:
            return None
        if len(candidates) > 1:
            raise EditorError(f"Piece name {name!r} is not unique", code="expression")
        return candidates[0]

    @staticmethod
    def piece_key(piece: dict):
        return piece.get("id") or f"obj:{id(piece)}"

    @staticmethod
    def piece_label(piece: dict) -> str:
        return str(piece.get("name") or piece.get("label") or "piece")

    def local_scope(self, piece: dict, prefix: str = "") -> dict:
        return _evaluate_variables(
            piece.get("localVariables", []),
            base=self.global_scope,
            scope_name=_sub(prefix, "localVariables"),
        )

    def _to_mm(self, value: float) -> float:
        with mp.using_units(self.unit):
            return float(mp.to_mm(value))

    def _from_mm(self, value: float) -> float:
        with mp.using_units(self.unit):
            return float(mp.from_mm(value))

    def _find_point(self, piece: dict, name: str, path: str, *, piece_context: bool = False) -> tuple[int, dict]:
        matches = [(index, point) for index, point in enumerate(piece.get("points", [])) if str(point.get("name", "")).strip() == name]
        if not matches:
            if piece_context:
                raise EditorError(
                    f"Unknown point {name!r} on piece {self.piece_label(piece)!r}",
                    path=path,
                    code="expression",
                )
            raise EditorError(f"Unknown point {name!r} in reference", path=path, code="expression")
        if len(matches) > 1:
            raise EditorError(
                f"Duplicate point name {name!r} on piece {self.piece_label(piece)!r}",
                path=path,
                code="validation",
            )
        return matches[0]

    def resolve_point(
        self,
        piece: dict,
        name: str,
        axis: str,
        *,
        path: str,
        ref_label: str | None = None,
        scope: dict | None = None,
    ) -> float:
        key = (self.piece_key(piece), name, axis)
        if key in self.point_memo:
            return self.point_memo[key]
        label = ref_label or f"[{name}].{axis}"
        try:
            index, point = self._find_point(piece, name, path)
        except EditorError as exc:
            if "Unknown point" in exc.message and ref_label is not None:
                raise EditorError(
                    f"Unknown point {name!r} in reference {ref_label}",
                    path=path,
                    code="expression",
                ) from None
            raise
        if key in self.point_visiting:
            cycle_start = self.point_visiting.index(key)
            cycle = self.point_visiting[cycle_start:] + [key]
            chain = " -> ".join(self.point_labels.get(item, str(item)) for item in cycle)
            raise EditorError(f"Circular point reference: {chain}", path=path, code="expression")
        self.point_visiting.append(key)
        if key not in self.point_labels:
            self.point_labels[key] = label
        try:
            raw = point.get(axis, "")
            if raw is None or (isinstance(raw, str) and not raw.strip()):
                raise EditorError(f"{axis} is required", path=path, code="expression")
            local_scope = scope if scope is not None else self.local_scope(piece)
            value = self.evaluate_expression(piece, raw, path, local_scope, allow_self=False)
            value = float(value)
        finally:
            if self.point_visiting and self.point_visiting[-1] == key:
                self.point_visiting.pop()
        self.point_memo[key] = value
        return value

    def evaluate_points(self, piece: dict, prefix: str = "", *, best_effort: bool = False) -> list[dict]:
        points = list(piece.get("points", []))
        names: list[str] = []
        seen: set[str] = set()
        scope = self.local_scope(piece, prefix)
        raw_points: list[dict] = []
        for index, point in enumerate(points):
            ppath = _sub(prefix, f"points[{index}]")
            name = str(point.get("name", "")).strip()
            if not name:
                if best_effort:
                    continue
                raise EditorError("Point name must not be empty", path=_sub(ppath, "name"), code="validation")
            if name in seen:
                if best_effort:
                    continue
                raise EditorError(f"Duplicate point name {name!r}", path=_sub(ppath, "name"), code="validation")
            seen.add(name)
            names.append(name)
        for index, point in enumerate(points):
            ppath = _sub(prefix, f"points[{index}]")
            name = str(point.get("name", "")).strip()
            if not name or names.count(name) != 1:
                continue
            if not names:
                continue
            try:
                x_base = self.resolve_point(
                    piece,
                    name,
                    "x",
                    path=_sub(ppath, "x"),
                    ref_label=f"[{name}].x",
                    scope=scope,
                )
                y_base = self.resolve_point(
                    piece,
                    name,
                    "y",
                    path=_sub(ppath, "y"),
                    ref_label=f"[{name}].y",
                    scope=scope,
                )
                x_mm = self._to_mm(x_base)
                y_mm = self._to_mm(y_base)
            except EditorError:
                if best_effort:
                    continue
                raise
            raw_points.append(
                {
                    "id": point["id"],
                    "name": name,
                    "xMm": x_mm,
                    "yMm": y_mm,
                }
            )
        return raw_points

    def _circular_chain(self, stack: list[tuple[object, dict]], target_piece: dict) -> str:
        target_key = self.piece_key(target_piece)
        start = next((i for i, (key, _piece) in enumerate(stack) if key == target_key), 0)
        cycle = stack[start:] + [(target_key, target_piece)]
        return " -> ".join(self.piece_label(piece) for _key, piece in cycle)

    def shape_preview(self, piece: dict) -> tuple[object, dict]:
        key = self.piece_key(piece)
        if key in self.shape_results:
            return self.shape_results[key]
        if key in self.final_results:
            return self.final_results[key]
        if any(item_key == key for item_key, _item in self.building_shape):
            raise EditorError(
                f"Circular piece length reference: {self._circular_chain(self.building_shape, piece)}",
                code="expression",
            )
        self.building_shape.append((key, piece))
        try:
            spec, info = _build_piece_spec(self, piece, phase="shape")
            result = _build_from_spec(spec, piece)
            self.shape_results[key] = (result, info)
            return result, info
        finally:
            if self.building_shape and self.building_shape[-1][0] == key:
                self.building_shape.pop()

    def build_final_result(self, piece: dict) -> tuple[object, dict]:
        key = self.piece_key(piece)
        if key in self.final_results:
            return self.final_results[key]
        if any(item_key == key for item_key, _item in self.building_final):
            raise EditorError(
                f"Circular piece length reference: {self._circular_chain(self.building_final, piece)}",
                code="expression",
            )
        self.building_final.append((key, piece))
        try:
            spec, info = _build_piece_spec(self, piece, phase="full")
            result = _build_from_spec(spec, piece)
            self.final_results[key] = (result, info)
            return result, info
        finally:
            if self.building_final and self.building_final[-1][0] == key:
                self.building_final.pop()

    def _length_between(
        self,
        owner_piece: dict,
        target_piece: dict,
        point_a: str,
        point_b: str,
        edge: str,
        *,
        path: str,
        allow_self: bool,
        label: str,
    ) -> float:
        target_label = self.piece_label(target_piece)
        if self.piece_key(target_piece) == self.piece_key(owner_piece):
            if not allow_self:
                raise EditorError(
                    f"Circular piece length reference: {target_label} -> {target_label} "
                    "(a piece cannot use its own length in its outline geometry)",
                    path=path,
                    code="expression",
                )
            try:
                result, _info = self.shape_preview(target_piece)
            except EditorError as exc:
                raise EditorError(exc.message, path=path, code=exc.code) from None
        else:
            try:
                result, _info = self.build_final_result(target_piece)
            except EditorError as exc:
                raise EditorError(exc.message, path=path, code=exc.code) from None
        try:
            self._find_point(target_piece, point_a, path, piece_context=True)
            self._find_point(target_piece, point_b, path, piece_context=True)
            coords_a = (
                self._to_mm(
                    self.resolve_point(
                        target_piece, point_a, "x", path=path, ref_label=f"[{point_a}].x"
                    )
                ),
                self._to_mm(
                    self.resolve_point(
                        target_piece, point_a, "y", path=path, ref_label=f"[{point_a}].y"
                    )
                ),
            )
            coords_b = (
                self._to_mm(
                    self.resolve_point(
                        target_piece, point_b, "x", path=path, ref_label=f"[{point_b}].x"
                    )
                ),
                self._to_mm(
                    self.resolve_point(
                        target_piece, point_b, "y", path=path, ref_label=f"[{point_b}].y"
                    )
                ),
            )
            length_mm = result.length_between(coords_a, coords_b, edge)
        except EditorError as exc:
            raise EditorError(exc.message, path=path, code=exc.code) from None
        except (ValueError, TypeError) as exc:
            raise EditorError(f"Piece {target_label!r}: {exc}", path=path, code="expression") from None
        return self._from_mm(float(length_mm))

    def evaluate_expression(
        self,
        piece: dict,
        expression,
        path: str,
        scope: dict,
        *,
        allow_self: bool,
    ) -> float:
        if not isinstance(expression, str):
            try:
                return float(mp.evaluate_expression(expression, scope))
            except mp.ExpressionError as exc:
                raise EditorError(str(exc), path=path, code="expression") from None
        translator = _ExpressionTranslator(self, piece, path, scope)
        translated = translator.translate(expression)
        local_scope = dict(scope)
        for token, dependency in translator.dependencies:
            kind = dependency[0]
            if kind == "point":
                _kind, target, point_name, axis, label = dependency
                value = self.resolve_point(
                    target, point_name, axis, path=path, ref_label=label
                )
            elif kind == "length":
                _kind, owner, target, point_a, point_b, edge, label = dependency
                value = self._length_between(
                    owner,
                    target,
                    point_a,
                    point_b,
                    edge,
                    path=path,
                    allow_self=allow_self,
                    label=label,
                )
            else:  # pragma: no cover - defensive
                raise EditorError(f"Unsupported expression reference {kind!r}", path=path, code="internal")
            local_scope[token] = value
        try:
            number = mp.evaluate_expression(translated, local_scope)
        except mp.ExpressionError as exc:
            message = str(exc)
            for token, label in translator.labels.items():
                message = message.replace(token, label)
            raise EditorError(message, path=path, code="expression") from None
        return float(number)

    def num_expr(
        self,
        piece: dict,
        value,
        scope: dict,
        path: str,
        *,
        length: bool = False,
        default=None,
        name: str | None = None,
        allow_self: bool = False,
    ):
        if value is None or (isinstance(value, str) and not value.strip()):
            if default is None:
                label = name or path
                raise EditorError(f"{label} is required", path=path, code="expression")
            value = default
        number = self.evaluate_expression(piece, value, path, scope, allow_self=allow_self)
        if length:
            return self._to_mm(number)
        return float(number)

    def optional_num_expr(
        self,
        piece: dict,
        value,
        scope: dict,
        path: str,
        *,
        length: bool = False,
        allow_self: bool = False,
    ):
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        return self.num_expr(
            piece, value, scope, path, length=length, allow_self=allow_self
        )


def _build_from_spec(spec: dict, piece: dict):
    try:
        return mp.build_from_spec(spec)
    except mp.PieceSpecError as exc:
        old_path = exc.path or "build"
        reason = str(exc)
        if old_path and reason.startswith(old_path + ": "):
            reason = reason[len(old_path) + 1 :]
        raise EditorError(reason, path=_map_spec_path(exc.path or "build", piece), code="library") from None
    except ValueError as exc:
        raise EditorError(str(exc), path="build", code="library") from None


def _map_spec_path(path: str | None, piece: dict) -> str | None:
    """Translate library spec paths (snake_case/indices) to editor paths."""
    if not path:
        return path
    field_names = {
        "corner_radius": "cornerRadius",
        "corner_allowance": "cornerAllowance",
        "join_style": "joinStyle",
        "miter_limit": "miterLimit",
        "offset_side": "offsetSide",
        "on_fold": "onFold",
        "to": "toPointId",
        "toPointId[": "toPointIds[",
        "params.sag": "sag",
        "params.split": "split",
        "params.bend_radius": "bendRadius",
        "params.tension": "tension",
        "params.radius": "arcRadius",
        "params.side": "arcSide",
        "params.large_arc": "arcLarge",
        "internal_seams": "internalSeams",
        "bend_radius": "bendRadius",
        "tension": "tension",
        "arcRadius": "arcRadius",
    }
    text = path
    for old, new in field_names.items():
        text = text.replace(old, new)
    connections = piece.get("connections", [])
    operations = piece.get("operations", [])
    holes = piece.get("holes", [])
    annotations = piece.get("annotations", [])
    prefixes = [
        ("connections", connections),
        ("operations", operations),
        ("holes", holes),
        ("annotations", annotations),
    ]
    for name, items in prefixes:
        marker = name + "["
        position = text.find(marker)
        if position >= 0:
            end = text.find("]", position)
            if end > position:
                try:
                    index = int(text[position + len(marker) : end])
                    if 0 <= index < len(items):
                        text = text[:position] + f"{name}.{items[index]['id']}" + text[end + 1 :]
                except ValueError:
                    pass
    return text


def _build_piece_spec(
    ctx: _ProjectEvaluator,
    piece: dict,
    *,
    phase: str = "full",
    prefix: str = "",
    include_ops: bool = True,
    visiting: frozenset | None = None,
    _nested: bool = False,
):
    visiting = visiting or frozenset()
    piece_id = piece.get("id", "")
    base = piece.get("name", "") or "piece"
    shape_only = phase == "shape"
    if not isinstance(base, str) or not base.strip():
        raise EditorError("Piece name must not be empty", path=_sub(prefix, "name"), code="validation")

    scope = ctx.local_scope(piece, prefix)

    def num(expr, path, *, length=False, default=None, name=None, allow_self=False):
        return ctx.num_expr(
            piece,
            expr,
            scope,
            path,
            length=length,
            default=default,
            name=name,
            allow_self=allow_self,
        )

    def opt_num(expr, path, *, length=False, allow_self=False):
        return ctx.optional_num_expr(
            piece, expr, scope, path, length=length, allow_self=allow_self
        )

    # Points (coordinates may reference points anywhere in the project)
    points_spec = {}
    points_by_id = {}
    points_by_name = {}
    raw_points = ctx.evaluate_points(piece, prefix)
    for point_data in raw_points:
        point_id = point_data["id"]
        name = point_data["name"]
        x_mm = point_data["xMm"]
        y_mm = point_data["yMm"]
        points_by_id[point_id] = {"id": point_id, "name": name, "x_mm": x_mm, "y_mm": y_mm}
        points_by_name[name] = (x_mm, y_mm)
        points_spec[name] = [x_mm, y_mm]

    # Start
    start_path = _sub(prefix, "start")
    start = piece.get("start") or {}
    start_point_id = start.get("pointId")
    if not start_point_id:
        raise EditorError("Choose a start point", path=_sub(start_path, "pointId"), code="validation")
    if start_point_id not in points_by_id:
        raise EditorError("Start point does not exist", path=_sub(start_path, "pointId"), code="validation")
    corner_radius = opt_num(
        start.get("cornerRadius", ""), _sub(start_path, "cornerRadius"), length=True, allow_self=False
    )
    corner_allowance = (
        None
        if shape_only
        else opt_num(
            start.get("cornerAllowance", ""),
            _sub(start_path, "cornerAllowance"),
            length=True,
            allow_self=True,
        )
    )
    if corner_allowance is not None and corner_radius is None:
        raise EditorError(
            "corner_allowance requires corner_radius",
            path=_sub(start_path, "cornerAllowance"),
            code="validation",
        )
    start_spec = {
        "point": points_by_id[start_point_id]["name"],
        "corner_radius": corner_radius,
        "corner_allowance": corner_allowance,
    }

    # Connections
    connections_spec = []
    for index, conn in enumerate(piece.get("connections", [])):
        cpath = _sub(prefix, f"connections[{index}]")
        kind = conn.get("type")
        raw_folds = conn.get("folds", [])
        if raw_folds is None:
            raw_folds = []
        if not isinstance(raw_folds, list):
            raise EditorError(
                "folds must be a list of width expressions",
                path=_sub(cpath, "folds"),
                code="validation",
            )
        folds_spec = []
        if not shape_only:
            for fold_index, fold_expr in enumerate(raw_folds):
                fpath = _sub(cpath, f"folds[{fold_index}]")
                width = num(
                    fold_expr, fpath, length=True, name="Fold width", allow_self=True
                )
                if width <= 0.0:
                    raise EditorError("Fold width must be positive", path=fpath, code="validation")
                folds_spec.append(float(width))
        if shape_only:
            allowance = 0.0
        elif folds_spec:
            allowance = float(sum(folds_spec))
        else:
            allowance = num(
                conn.get("allowance", "0"),
                _sub(cpath, "allowance"),
                length=True,
                default="0",
                allow_self=True,
            )
        c_radius = opt_num(
            conn.get("cornerRadius", ""), _sub(cpath, "cornerRadius"), length=True, allow_self=False
        )
        c_allowance = (
            None
            if shape_only
            else opt_num(
                conn.get("cornerAllowance", ""),
                _sub(cpath, "cornerAllowance"),
                length=True,
                allow_self=True,
            )
        )
        notches_spec = []
        if not shape_only:
            for notch_index, notch in enumerate(conn.get("notches", [])):
                npath = _sub(cpath, f"notches[{notch_index}]")
                mode = notch.get("mode", "at")
                value = num(
                    notch.get("value", ""),
                    _sub(npath, "value"),
                    length=(mode == "distance"),
                    name="value",
                    allow_self=True,
                )
                if mode == "at":
                    notches_spec.append(
                        {"at": value, "distance": None, "label": _label(notch.get("label", ""))}
                    )
                else:
                    notches_spec.append(
                        {"at": None, "distance": value, "label": _label(notch.get("label", ""))}
                    )
        label = _label(conn.get("label", ""))
        fold = bool(conn.get("fold", False))

        if kind == "close":
            connections_spec.append(
                {
                    "type": "close",
                    "to": None,
                    "params": {},
                    "allowance": allowance,
                    "corner_radius": None,
                    "corner_allowance": None,
                    "notches": notches_spec,
                    "fold": fold,
                    "folds": folds_spec,
                    "label": label,
                }
            )
            continue

        if kind in (
            "line",
            "parabola",
            "catenary",
            "tangent_arc",
            "biarc",
            "arc",
            "polyline",
            "spline",
            "arc3",
        ):
            pass
        else:
            raise EditorError(f"Unknown connection type {kind!r}", path=_sub(cpath, "type"), code="validation")

        if c_allowance is not None and c_radius is None:
            raise EditorError(
                "corner_allowance requires corner_radius",
                path=_sub(cpath, "cornerAllowance"),
                code="validation",
            )

        if kind in ("polyline", "spline", "arc3"):
            raw_ids = conn.get("toPointIds")
            if not isinstance(raw_ids, list) or len(raw_ids) == 0:
                fallback = conn.get("toPointId")
                raw_ids = [fallback] if fallback else []
            if len(raw_ids) == 0:
                raise EditorError(
                    "Choose at least one target point",
                    path=_sub(cpath, "toPointIds"),
                    code="validation",
                )
            if kind == "arc3" and len(raw_ids) != 2:
                raise EditorError(
                    "Arc through 3 points needs exactly two target points",
                    path=_sub(cpath, "toPointIds"),
                    code="validation",
                )
            target_names = []
            for target_index, target_id in enumerate(raw_ids):
                if not isinstance(target_id, str) or target_id not in points_by_id:
                    raise EditorError(
                        "Target point does not exist",
                        path=_sub(cpath, f"toPointIds[{target_index}]"),
                        code="validation",
                    )
                target_names.append(points_by_id[target_id]["name"])
            params = {}
            if kind == "polyline":
                bend = num(
                    conn.get("bendRadius", "0"),
                    _sub(cpath, "bendRadius"),
                    length=True,
                    default="0",
                    allow_self=False,
                )
                if bend < 0:
                    raise EditorError(
                        "Bend radius must not be negative",
                        path=_sub(cpath, "bendRadius"),
                        code="validation",
                    )
                params["bend_radius"] = bend
            elif kind == "spline":
                tension = num(
                    conn.get("tension", "0.5"),
                    _sub(cpath, "tension"),
                    default="0.5",
                    allow_self=False,
                )
                if not 0.0 <= tension <= 1.0:
                    raise EditorError(
                        "Tension must be between 0 and 1",
                        path=_sub(cpath, "tension"),
                        code="validation",
                    )
                params["tension"] = tension
            connections_spec.append(
                {
                    "type": kind,
                    "to": target_names,
                    "params": params,
                    "allowance": allowance,
                    "corner_radius": c_radius,
                    "corner_allowance": c_allowance,
                    "notches": notches_spec,
                    "fold": fold,
                    "folds": folds_spec,
                    "label": label,
                }
            )
            continue

        target_id = conn.get("toPointId")
        if not target_id:
            raise EditorError("Choose a target point", path=_sub(cpath, "toPointId"), code="validation")
        if target_id not in points_by_id:
            raise EditorError("Target point does not exist", path=_sub(cpath, "toPointId"), code="validation")
        params = {}
        if kind in ("parabola", "catenary"):
            params["sag"] = num(
                conn.get("sag", ""), _sub(cpath, "sag"), length=True, name="sag", allow_self=False
            )
        elif kind == "biarc":
            split = num(
                conn.get("split", "0.5"),
                _sub(cpath, "split"),
                default="0.5",
                allow_self=False,
            )
            if not 0.0 < split < 1.0:
                raise EditorError(
                    "split must be strictly between 0 and 1",
                    path=_sub(cpath, "split"),
                    code="validation",
                )
            params["split"] = split
        elif kind == "arc":
            radius = opt_num(
                conn.get("arcRadius", ""),
                _sub(cpath, "arcRadius"),
                length=True,
                allow_self=False,
            )
            if radius is not None and radius <= 0.0:
                raise EditorError(
                    "Arc radius must be positive",
                    path=_sub(cpath, "arcRadius"),
                    code="validation",
                )
            side = conn.get("arcSide") or "left"
            if side not in ("left", "right"):
                raise EditorError(
                    "Arc side must be left or right", path=_sub(cpath, "arcSide"), code="validation"
                )
            params = {"radius": radius, "side": side, "large_arc": bool(conn.get("arcLarge", False))}
        connections_spec.append(
            {
                "type": kind,
                "to": points_by_id[target_id]["name"],
                "params": params,
                "allowance": allowance,
                "corner_radius": c_radius,
                "corner_allowance": c_allowance,
                "notches": notches_spec,
                "fold": fold,
                "folds": folds_spec,
                "label": label,
            }
        )

    # Internal seams (sewing/attachment guides drawn inside the piece)
    internal_seams_spec = []
    internal_seam_nodes_mm = []
    if not shape_only:
        _seam_kinds = {"line", "polyline", "spline", "arc", "arc3", "parabola", "catenary"}
        _seam_required = {"line": 2, "arc": 2, "parabola": 2, "catenary": 2, "arc3": 3}
        for seam_index, seam_def in enumerate(piece.get("internalSeams", [])):
            spath = _sub(prefix, f"internalSeams[{seam_index}]")
            seam_kind = seam_def.get("kind", "spline")
            if seam_kind not in _seam_kinds:
                raise EditorError(
                    f"Unknown internal seam kind {seam_kind!r}",
                    path=_sub(spath, "kind"),
                    code="validation",
                )
            raw_nodes = seam_def.get("nodes", [])
            if not isinstance(raw_nodes, list):
                raise EditorError(
                    "Internal seam nodes must be a list",
                    path=_sub(spath, "nodes"),
                    code="validation",
                )
            if seam_kind in _seam_required and len(raw_nodes) != _seam_required[seam_kind]:
                raise EditorError(
                    f"{seam_kind} seam needs exactly {_seam_required[seam_kind]} nodes",
                    path=_sub(spath, "nodes"),
                    code="validation",
                )
            if len(raw_nodes) < 2:
                raise EditorError(
                    "Internal seam needs at least two nodes",
                    path=_sub(spath, "nodes"),
                    code="validation",
                )
            seam_nodes_spec = []
            for node_index, node in enumerate(raw_nodes):
                npath = _sub(spath, f"nodes[{node_index}]")
                nx = num(
                    node.get("x", ""), _sub(npath, "x"), length=True, name="x", allow_self=True
                )
                ny = num(
                    node.get("y", ""), _sub(npath, "y"), length=True, name="y", allow_self=True
                )
                seam_nodes_spec.append([nx, ny])
            seam_params = {}
            if seam_kind == "polyline":
                bend = num(
                    seam_def.get("bendRadius", "0"),
                    _sub(spath, "bendRadius"),
                    length=True,
                    default="0",
                    allow_self=True,
                )
                if bend < 0.0:
                    raise EditorError(
                        "Bend radius must not be negative",
                        path=_sub(spath, "bendRadius"),
                        code="validation",
                    )
                seam_params["bend_radius"] = bend
            elif seam_kind == "spline":
                tension = num(
                    seam_def.get("tension", "0.5"),
                    _sub(spath, "tension"),
                    default="0.5",
                    allow_self=True,
                )
                if not 0.0 <= tension <= 1.0:
                    raise EditorError(
                        "Tension must be between 0 and 1",
                        path=_sub(spath, "tension"),
                        code="validation",
                    )
                seam_params["tension"] = tension
            elif seam_kind in ("parabola", "catenary"):
                seam_params["sag"] = num(
                    seam_def.get("sag", ""),
                    _sub(spath, "sag"),
                    length=True,
                    name="sag",
                    allow_self=True,
                )
            elif seam_kind == "arc":
                radius = opt_num(
                    seam_def.get("arcRadius", ""),
                    _sub(spath, "arcRadius"),
                    length=True,
                    allow_self=True,
                )
                if radius is not None and radius <= 0.0:
                    raise EditorError(
                        "Arc radius must be positive",
                        path=_sub(spath, "arcRadius"),
                        code="validation",
                    )
                side = seam_def.get("arcSide") or "left"
                if side not in ("left", "right"):
                    raise EditorError(
                        "Arc side must be left or right", path=_sub(spath, "arcSide"), code="validation"
                    )
                seam_params = {
                    "radius": radius,
                    "side": side,
                    "large_arc": bool(seam_def.get("arcLarge", False)),
                }
            seam_notches = []
            for notch_index, notch in enumerate(seam_def.get("notches", [])):
                npath = _sub(spath, f"notches[{notch_index}]")
                mode = notch.get("mode", "at")
                value = num(
                    notch.get("value", ""),
                    _sub(npath, "value"),
                    length=(mode == "distance"),
                    name="value",
                    allow_self=True,
                )
                if mode == "at":
                    seam_notches.append(
                        {"at": value, "distance": None, "label": _label(notch.get("label", ""))}
                    )
                else:
                    seam_notches.append(
                        {"at": None, "distance": value, "label": _label(notch.get("label", ""))}
                    )
            internal_seam_nodes_mm.append([[float(nx), float(ny)] for nx, ny in seam_nodes_spec])
            internal_seams_spec.append(
                {
                    "kind": seam_kind,
                    "label": _label(seam_def.get("label", "")),
                    "nodes": seam_nodes_spec,
                    "params": seam_params,
                    "notches": seam_notches,
                }
            )

    # Holes
    holes_spec = []
    hole_polygon_points_mm = []
    if not shape_only:
        for index, hole in enumerate(piece.get("holes", [])):
            hpath = _sub(prefix, f"holes[{index}]")
            allowance = opt_num(
                hole.get("allowance", ""),
                _sub(hpath, "allowance"),
                length=True,
                allow_self=True,
            )
            h_label = _label(hole.get("label", ""))
            join_style = hole.get("joinStyle") or None
            miter_limit = opt_num(
                hole.get("miterLimit", ""), _sub(hpath, "miterLimit"), allow_self=True
            )
            kind = hole.get("kind")
            if kind == "polygon":
                polygon = []
                for point_index, point in enumerate(hole.get("points", [])):
                    ppath = _sub(hpath, f"points[{point_index}]")
                    x_mm = num(
                        point.get("x", ""), _sub(ppath, "x"), length=True, name="x", allow_self=True
                    )
                    y_mm = num(
                        point.get("y", ""), _sub(ppath, "y"), length=True, name="y", allow_self=True
                    )
                    polygon.append([x_mm, y_mm])
                contour = {"kind": "polygon", "points": polygon}
                hole_polygon_points_mm.append([[float(x), float(y)] for x, y in polygon])
            elif kind == "piece":
                target_id = hole.get("pieceId")
                if not target_id:
                    raise EditorError(
                        "Choose a contour piece", path=_sub(hpath, "pieceId"), code="validation"
                    )
                if target_id not in ctx.pieces_by_id:
                    raise EditorError(
                        "Contour piece does not exist",
                        path=_sub(hpath, "pieceId"),
                        code="validation",
                    )
                if target_id in visiting or target_id == piece_id:
                    raise EditorError(
                        "Cyclic hole contour reference",
                        path=_sub(hpath, "pieceId"),
                        code="validation",
                    )
                target = ctx.pieces_by_id[target_id]
                if target.get("operations") or target.get("annotations"):
                    raise EditorError(
                        "Hole contour piece cannot have post-build operations or annotations",
                        path=_sub(hpath, "pieceId"),
                        code="validation",
                    )
                nested_spec, _ = _build_piece_spec(
                    ctx,
                    target,
                    phase="full",
                    prefix=_sub(hpath, "contour"),
                    include_ops=False,
                    visiting=visiting | {piece_id},
                    _nested=True,
                )
                contour = {"kind": "piece", "spec": nested_spec}
                hole_polygon_points_mm.append(None)
            else:
                raise EditorError(
                    "Hole kind must be polygon or piece",
                    path=_sub(hpath, "kind"),
                    code="validation",
                )
            holes_spec.append(
                {
                    "contour": contour,
                    "allowance": allowance,
                    "label": h_label,
                    "join_style": join_style,
                    "miter_limit": miter_limit,
                }
            )

    # Settings
    settings = piece.get("settings") or {}
    spath = _sub(prefix, "settings")
    join_style = settings.get("joinStyle", "miter")
    if join_style not in ("miter", "bevel", "round"):
        raise EditorError(
            "join_style must be 'miter', 'bevel' or 'round'",
            path=_sub(spath, "joinStyle"),
            code="validation",
        )
    offset_side = settings.get("offsetSide", "left")
    miter_unequal_allowances = bool(settings.get("miterUnequalAllowances", False))
    if offset_side not in ("left", "right"):
        raise EditorError(
            "offset_side must be 'left' or 'right'",
            path=_sub(spath, "offsetSide"),
            code="validation",
        )
    if shape_only:
        miter_limit = 4.0
    else:
        miter_limit = num(
            settings.get("miterLimit", "4"),
            _sub(spath, "miterLimit"),
            default="4",
            allow_self=True,
        )
    if miter_limit <= 1.0:
        raise EditorError(
            "miter_limit must be greater than 1",
            path=_sub(spath, "miterLimit"),
            code="validation",
        )
    # tolerance is always in millimetres, never scaled by the project unit
    tolerance = num(
        settings.get("tolerance", "0.02"),
        _sub(spath, "tolerance"),
        default="0.02",
        allow_self=False,
    )
    if tolerance <= 0.0:
        raise EditorError(
            "tolerance must be a positive number of mm",
            path=_sub(spath, "tolerance"),
            code="validation",
        )

    # Metadata
    metadata = piece.get("metadata") or {}
    mpath = _sub(prefix, "metadata")
    quantity = metadata.get("quantity", 1)
    if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity < 1:
        raise EditorError(
            "Quantity must be a positive integer",
            path=_sub(mpath, "quantity"),
            code="validation",
        )
    grainline = metadata.get("grainline") or None
    if grainline not in (None, "vertical", "horizontal"):
        raise EditorError(
            "grainline must be vertical, horizontal or empty",
            path=_sub(mpath, "grainline"),
            code="validation",
        )

    # Post-build operations
    operations_spec = []
    if include_ops:
        for index, op in enumerate(piece.get("operations", [])):
            opath = _sub(prefix, f"operations[{index}]")
            kind = op.get("type")
            if kind == "add_notch":
                if shape_only:
                    continue
                mode = op.get("mode", "at")
                value = num(
                    op.get("value", ""),
                    _sub(opath, "value"),
                    length=(mode == "distance"),
                    name="value",
                    allow_self=True,
                )
                operations_spec.append(
                    {
                        "type": "add_notch",
                        "edge": _int_field(op.get("edge"), _sub(opath, "edge")),
                        "at": value if mode == "at" else None,
                        "distance": value if mode == "distance" else None,
                        "label": _label(op.get("label", "")),
                    }
                )
            elif kind == "add_dart":
                if shape_only:
                    continue
                mode = op.get("mode", "at")
                value = num(
                    op.get("value", ""),
                    _sub(opath, "value"),
                    length=(mode == "distance"),
                    name="value",
                    allow_self=True,
                )
                width = num(
                    op.get("width", ""),
                    _sub(opath, "width"),
                    length=True,
                    name="width",
                    allow_self=True,
                )
                apex_mode = op.get("apexMode", "depth")
                if apex_mode == "depth":
                    depth = num(
                        op.get("depth", ""),
                        _sub(opath, "depth"),
                        length=True,
                        name="depth",
                        allow_self=True,
                    )
                    apex = None
                else:
                    depth = None
                    apex = [
                        num(
                            op.get("apexX", ""),
                            _sub(opath, "apexX"),
                            length=True,
                            name="apex x",
                            allow_self=True,
                        ),
                        num(
                            op.get("apexY", ""),
                            _sub(opath, "apexY"),
                            length=True,
                            name="apex y",
                            allow_self=True,
                        ),
                    ]
                operations_spec.append(
                    {
                        "type": "add_dart",
                        "edge": _int_field(op.get("edge"), _sub(opath, "edge")),
                        "at": value if mode == "at" else None,
                        "distance": value if mode == "distance" else None,
                        "width": width,
                        "depth": depth,
                        "apex": apex,
                        "label": _label(op.get("label", "")),
                    }
                )
            elif kind in ("mirror_join", "mirror"):
                axis = op.get("axis", "x")
                if axis not in ("x", "y"):
                    raise EditorError(
                        "axis must be 'x' or 'y'",
                        path=_sub(opath, "axis"),
                        code="validation",
                    )
                at = num(
                    op.get("at", "0"),
                    _sub(opath, "at"),
                    length=True,
                    default="0",
                    allow_self=False,
                )
                operations_spec.append({"type": kind, "axis": axis, "at": at})
            elif kind == "rotate":
                angle = num(
                    op.get("angle", ""),
                    _sub(opath, "angle"),
                    name="angle",
                    allow_self=False,
                )
                origin = [
                    num(
                        op.get("originX", "0"),
                        _sub(opath, "originX"),
                        length=True,
                        default="0",
                        allow_self=False,
                    ),
                    num(
                        op.get("originY", "0"),
                        _sub(opath, "originY"),
                        length=True,
                        default="0",
                        allow_self=False,
                    ),
                ]
                operations_spec.append({"type": "rotate", "angle": angle, "origin": origin})
            elif kind == "translate":
                dx = num(
                    op.get("dx", "0"),
                    _sub(opath, "dx"),
                    length=True,
                    default="0",
                    allow_self=False,
                )
                dy = num(
                    op.get("dy", "0"),
                    _sub(opath, "dy"),
                    length=True,
                    default="0",
                    allow_self=False,
                )
                operations_spec.append({"type": "translate", "dx": dx, "dy": dy})
            elif kind == "rename":
                if shape_only:
                    continue
                name = _nonempty(op.get("name", ""))
                if not name:
                    raise EditorError(
                        "name is required", path=_sub(opath, "name"), code="validation"
                    )
                operations_spec.append(
                    {"type": "rename", "name": name, "label": _label(op.get("label", ""))}
                )
            else:
                raise EditorError(
                    f"Unknown operation type {kind!r}",
                    path=_sub(opath, "type"),
                    code="validation",
                )

    # Free annotations
    annotations_spec = []
    if include_ops and not shape_only:
        for index, ann in enumerate(piece.get("annotations", [])):
            apath = _sub(prefix, f"annotations[{index}]")
            x_mm = num(
                ann.get("x", ""), _sub(apath, "x"), length=True, name="x", allow_self=True
            )
            y_mm = num(
                ann.get("y", ""), _sub(apath, "y"), length=True, name="y", allow_self=True
            )
            size_value = ann.get("size", "")
            if size_value is None or (isinstance(size_value, str) and not size_value.strip()):
                size_mm = None
            else:
                size_mm = num(
                    size_value, _sub(apath, "size"), length=True, name="size", allow_self=True
                )
            rotation = num(
                ann.get("rotation", "0"),
                _sub(apath, "rotation"),
                default="0",
                allow_self=True,
            )
            anchor = ann.get("anchor", "start")
            if anchor not in ("start", "middle", "end"):
                raise EditorError(
                    "anchor must be start, middle or end",
                    path=_sub(apath, "anchor"),
                    code="validation",
                )
            color = ann.get("color", "#222222")
            if not isinstance(color, str) or not color.strip():
                raise EditorError(
                    "Color must not be empty", path=_sub(apath, "color"), code="validation"
                )
            annotations_spec.append(
                {
                    "text": ann.get("text", ""),
                    "point": [x_mm, y_mm],
                    "size": size_mm,
                    "rotation": rotation,
                    "anchor": anchor,
                    "color": color,
                }
            )

    spec = {
        "format": mp.PIECE_SPEC_FORMAT,
        "version": mp.PIECE_SPEC_VERSION,
        "units": "mm",
        "name": base,
        "label": _label(piece.get("label", "")) or _label(piece.get("name", "")) or "Piece",
        "settings": {
            "join_style": join_style,
            "miter_limit": miter_limit,
            "tolerance": tolerance,
            "offset_side": offset_side,
            "miter_unequal_allowances": miter_unequal_allowances,
        },
        "metadata": {
            "qty": _nonempty(metadata.get("qty", "")),
            "quantity": quantity,
            "on_fold": bool(metadata.get("onFold", False)),
            "material": _nonempty(metadata.get("material", "")),
            "note": _nonempty(metadata.get("note", "")),
            "grainline": grainline,
        },
        "points": points_spec,
        "start": start_spec,
        "connections": connections_spec,
        "internal_seams": internal_seams_spec,
        "holes": holes_spec,
        "operations": operations_spec,
        "annotations": annotations_spec,
    }
    return spec, {
        "points": raw_points,
        "internal_seam_nodes_mm": internal_seam_nodes_mm,
        "hole_polygon_points_mm": hole_polygon_points_mm,
    }


def _build_piece(ctx: _ProjectEvaluator, piece: dict):
    """Build one piece through the evaluator; raises EditorError with editor-field paths."""
    return ctx.build_final_result(piece)


def _local_cut_paths_mm(result, low) -> list[list[list[float]]]:
    """Cut polygons (outer + holes) in millimetres relative to the transformed bounds low."""
    low_x = float(low[0])
    low_y = float(low[1])
    paths = [result.cut, *[hole.cut for hole in result.holes]]
    return [
        [[round(float(x) - low_x, 2), round(float(y) - low_y, 2)] for x, y in path]
        for path in paths
    ]


def _annotation_corners_mm(annotation):
    width = max(len(annotation.text), 1) * float(annotation.size) * 0.62
    if annotation.anchor == "middle":
        x0, x1 = -0.5 * width, 0.5 * width
    elif annotation.anchor == "end":
        x0, x1 = -width, 0.0
    else:
        x0, x1 = 0.0, width
    y0, y1 = -0.8 * float(annotation.size), 0.25 * float(annotation.size)
    corners = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], dtype=float)
    angle = math.radians(float(annotation.rotation))
    cosine, sine = math.cos(angle), math.sin(angle)
    rotate = np.array([[cosine, -sine], [sine, cosine]], dtype=float)
    return np.asarray(annotation.point, dtype=float) + corners @ rotate.T


def _local_bounds_points_mm(result, low) -> list[list[float]]:
    """Points that determine the transformed piece bounding box (for rotation previews)."""
    low_x = float(low[0])
    low_y = float(low[1])
    points: list[list[float]] = []
    for array in (result.cut, result.stitch):
        for x, y in array:
            points.append([round(float(x) - low_x, 2), round(float(y) - low_y, 2)])
    for annotation in result.annotations:
        for x, y in _annotation_corners_mm(annotation):
            points.append([round(float(x) - low_x, 2), round(float(y) - low_y, 2)])
    return points


def _edges_json(result) -> list[dict]:
    return [
        {
            "index": edge.index,
            "letter": edge.letter,
            "name": edge.name,
            "kind": edge.kind,
            "lengthMm": float(edge.length),
            "allowanceMm": float(edge.allowance),
            "label": edge.label,
            "fold": bool(edge.fold),
            "foldsMm": [float(width) for width in edge.folds],
            "pointsMm": [
                [round(float(x), 3), round(float(y), 3)] for x, y in edge.points
            ],
        }
        for edge in result.edges
    ]


def _preview_for_result(project: dict, result, raw_points: list[dict], edges: list[dict]) -> dict:
    base = project["unit"]
    display = project["displayUnit"]
    mp.set_units(base)
    preview_margin = mp.from_mm(10.0)
    preview_gap = mp.from_mm(10.0)
    sheet = mp.Sheet(
        margin=preview_margin,
        gap=preview_gap,
        columns=1,
        title=None,
        show_points=False,
        show_notches=True,
        show_edge_labels=True,
        show_length_table=False,
        show_darts=True,
        calibration_square=False,
    )
    # The sheet only needs a unique name; the technical suffix is not drawn.
    sheet.add(result.renamed(f"{result.name}__preview", label=result.label))
    low, high = result.bounds
    mp.set_units(display)
    placed, sheet_w, sheet_h, _cw, _ch = sheet._layout()
    svg = sheet.to_svg()
    mp.set_units(base)
    margin_mm = float(sheet.margin)
    points = []
    for point in raw_points:
        points.append(
            {
                "id": point["id"],
                "name": point["name"],
                "x": margin_mm + point["xMm"] - float(low[0]),
                "y": margin_mm + point["yMm"] - float(low[1]),
            }
        )
    # Recompute the shift using the layout result as a safety net for centering.
    if placed:
        shift_x = float(placed[0].shift[0])
        shift_y = float(placed[0].shift[1])
        points = [
            {
                "id": point["id"],
                "name": point["name"],
                "x": float(point["xMm"]) + shift_x,
                "y": float(point["yMm"]) + shift_y,
            }
            for point in raw_points
        ]
    return {
        "svg": svg,
        "viewBox": [float(sheet_w), float(sheet_h)],
        "marginMm": margin_mm,
        "boundsLowMm": [float(low[0]), float(low[1])],
        "points": points,
        "edges": edges,
    }


def _raw_points_for_error(ctx: _ProjectEvaluator, piece: dict) -> list[dict]:
    """Best-effort evaluation of point coordinates for the overlay when building fails."""
    try:
        return ctx.evaluate_points(piece, "", best_effort=True)
    except EditorError:
        return []


def _points_in_base(project: dict, raw_points: list[dict]) -> list[dict]:
    """Convert evaluated point coordinates (mm) to the project's base unit."""
    mp.set_units(project["unit"])
    return [
        {
            "id": point["id"],
            "name": point["name"],
            "x": float(mp.from_mm(point["xMm"])),
            "y": float(mp.from_mm(point["yMm"])),
        }
        for point in raw_points
    ]


def _internal_seams_json(project: dict, result, info: dict) -> list[dict]:
    mp.set_units(project["unit"])
    nodes_by_index = info.get("internal_seam_nodes_mm") or []
    entries = []
    for seam in getattr(result, "internal_seams", []):
        raw_nodes = nodes_by_index[seam.index] if seam.index < len(nodes_by_index) else []
        entries.append(
            {
                "index": seam.index,
                "label": seam.label,
                "kind": seam.kind,
                "lengthMm": float(seam.length),
                "nodes": [
                    {
                        "x": float(mp.from_mm(float(x))),
                        "y": float(mp.from_mm(float(y))),
                    }
                    for x, y in raw_nodes
                ],
            }
        )
    return entries


def _annotations_json(project: dict, result) -> list[dict]:
    mp.set_units(project["unit"])
    entries = []
    for index, ann in enumerate(getattr(result, "annotations", [])):
        entries.append(
            {
                "index": index,
                "text": ann.text,
                "x": float(mp.from_mm(float(ann.point[0]))),
                "y": float(mp.from_mm(float(ann.point[1]))),
                "size": float(mp.from_mm(float(ann.size))),
                "rotation": float(ann.rotation),
                "anchor": ann.anchor,
                "color": ann.color,
            }
        )
    return entries


def _holes_json(project: dict, piece: dict, result, info: dict) -> list[dict]:
    mp.set_units(project["unit"])
    raw_polygons = info.get("hole_polygon_points_mm") or []
    definitions = piece.get("holes", [])
    entries = []
    for index, hole in enumerate(getattr(result, "holes", [])):
        raw = raw_polygons[index] if index < len(raw_polygons) else None
        definition = definitions[index] if index < len(definitions) else {}
        entries.append(
            {
                "index": index,
                "label": hole.label,
                "kind": definition.get("kind", "polygon"),
                "polygonPoints": [
                    {
                        "x": float(mp.from_mm(float(x))),
                        "y": float(mp.from_mm(float(y))),
                    }
                    for x, y in (raw or [])
                ],
            }
        )
    return entries


def _measure_paths_json(project: dict, result) -> list[dict]:
    mp.set_units(project["unit"])
    paths: list[dict] = []

    def add_path(path_id: str, kind: str, label: str, points, closed: bool) -> None:
        pts = [[float(mp.from_mm(float(x))), float(mp.from_mm(float(y)))] for x, y in points]
        if len(pts) >= 2:
            paths.append(
                {
                    "id": path_id,
                    "kind": kind,
                    "label": label,
                    "closed": bool(closed),
                    "points": pts,
                }
            )

    add_path("outline:cut", "cut", "Cut line", result.cut, bool(result.closed))
    add_path("outline:stitch", "stitch", "Stitch line", result.stitch, bool(result.closed))
    for hole_index, hole in enumerate(getattr(result, "holes", [])):
        hole_label = hole.label or f"Hole {hole_index + 1}"
        add_path(f"hole:{hole_index}:cut", "holeCut", f"{hole_label} cut", hole.cut, True)
        add_path(f"hole:{hole_index}:stitch", "holeStitch", f"{hole_label} stitch", hole.stitch, True)
    for seam in getattr(result, "internal_seams", []):
        add_path(
            f"internal:{seam.index}",
            "internalSeam",
            f"Internal seam: {seam.name}",
            seam.points,
            False,
        )
    return paths


def _evaluate_piece(ctx: _ProjectEvaluator, project: dict, piece: dict) -> dict:
    mp.set_units(project["unit"])
    errors = []
    try:
        result, info = ctx.build_final_result(piece)
    except EditorError as exc:
        raw_points = _raw_points_for_error(ctx, piece)
        return {
            "ok": False,
            "errors": [{"path": exc.path, "message": exc.message, "code": exc.code}],
            "warnings": [],
            "preview": None,
            "evaluatedPoints": _points_in_base(project, raw_points),
            "edges": [],
            "internalSeams": [],
            "holes": [],
            "annotations": [],
            "measurePaths": [],
        }
    edges = _edges_json(result)
    try:
        preview = _preview_for_result(project, result, info["points"], edges)
    except Exception as exc:  # pragma: no cover - defensive UI resilience
        errors.append({"path": "preview", "message": f"{type(exc).__name__}: {exc}", "code": "internal"})
        preview = None
    evaluated_points = _points_in_base(project, info["points"])
    low, high = result.bounds
    outline_points = np.vstack([result.stitch, result.cut])
    outline_low = outline_points.min(axis=0)
    outline_high = outline_points.max(axis=0)
    return {
        "ok": True,
        "errors": errors,
        "warnings": list(result.warnings),
        "preview": preview,
        "evaluatedPoints": evaluated_points,
        "boundsMm": [float(low[0]), float(low[1]), float(high[0]), float(high[1])],
        "outlineBoundsMm": [
            float(outline_low[0]),
            float(outline_low[1]),
            float(outline_high[0]),
            float(outline_high[1]),
        ],
        "areaMm2": float(result.area),
        "materialAreaMm2": float(mp.piece_material_area_mm2(result)),
        "closed": bool(result.closed),
        "quantity": int(result.quantity),
        "grainline": result.grainline,
        "edges": edges,
        "internalSeams": _internal_seams_json(project, result, info),
        "holes": _holes_json(project, piece, result, info),
        "annotations": _annotations_json(project, result),
        "measurePaths": _measure_paths_json(project, result),
        "metadata": {
            "label": result.label,
            "qty": result.qty,
            "material": result.material,
            "note": result.note,
        },
    }


def _seam_part_for(piece_result, piece_def, edge_key: str, seam_key: str, seam: dict, side: str):
    seam_id = seam.get(seam_key)
    if seam_id:
        if not isinstance(seam_id, str):
            raise EditorError("Internal seam reference is invalid", path=f"seam.{seam_key}", code="validation")
        definitions = (piece_def or {}).get("internalSeams", [])
        index = next((i for i, item in enumerate(definitions) if item.get("id") == seam_id), None)
        if index is None:
            raise EditorError("Internal seam no longer exists", path=f"seam.{seam_key}", code="reference")
        if index >= len(getattr(piece_result, "internal_seams", [])):
            raise EditorError("Internal seam was not built", path=f"seam.{seam_key}", code="validation")
        return piece_result.internal_seam_part(index)
    edge = _int_field(seam.get(edge_key), f"seam.{edge_key}")
    return piece_result.seam_part(edge)


def _evaluate_seam(seam: dict, global_scope: dict, built: dict, pieces_by_id: dict) -> dict:
    try:
        a_piece_id = seam.get("aPieceId")
        b_piece_id = seam.get("bPieceId")
        piece_a = built.get(a_piece_id)
        piece_b = built.get(b_piece_id)
        if piece_a is None or piece_b is None:
            raise EditorError("Both pieces must build before seams can be matched", path="seam")
        tolerance_base = _num_expr(seam.get("tolerance", "0"), global_scope, "seam.tolerance", default="0")
        fraction = _num_expr(seam.get("fraction", "0.5"), global_scope, "seam.fraction", default="0.5")
        if not 0.0 < fraction < 1.0:
            raise EditorError("Notch fraction must be strictly between 0 and 1", path="seam.fraction", code="validation")
        part_a = _seam_part_for(piece_a, pieces_by_id.get(a_piece_id), "aEdge", "aSeamId", seam, "a")
        part_b = _seam_part_for(piece_b, pieces_by_id.get(b_piece_id), "bEdge", "bSeamId", seam, "b")
        match = mp.match_seams(
            part_a,
            part_b,
            tolerance=tolerance_base,
            warn=False,
        )
        return {
            "ok": True,
            "matched": bool(match.matched),
            "lengthAMm": float(match.length_a),
            "lengthBMm": float(match.length_b),
            "differenceMm": float(match.difference),
            "toleranceMm": float(match.tolerance),
            "message": match.message,
        }
    except EditorError as exc:
        return {"ok": False, "error": exc.message}
    except (ValueError, TypeError) as exc:
        return {"ok": False, "error": str(exc)}


def evaluate_project(payload: dict) -> dict:
    project = payload["project"]
    mp.set_units(project["unit"])
    try:
        global_scope = _evaluate_variables(project.get("variables", []), scope_name="variables")
    except EditorError as exc:
        return {
            "globalError": {"path": exc.path, "message": exc.message, "code": exc.code},
            "pieces": {},
            "seams": {},
        }
    pieces_by_id = {piece["id"]: piece for piece in project.get("pieces", [])}
    ctx = _ProjectEvaluator(project, global_scope)
    evaluations = {}
    built = {}
    for piece in project.get("pieces", []):
        evaluation = _evaluate_piece(ctx, project, piece)
        evaluations[piece["id"]] = evaluation
        if evaluation["ok"]:
            try:
                built[piece["id"]], _ = ctx.build_final_result(piece)
            except EditorError:
                # Should not happen after _evaluate_piece succeeded; be defensive.
                pass
    seams = {}
    for seam in project.get("seams", []):
        seams[seam["id"]] = _evaluate_seam(seam, global_scope, built, pieces_by_id)
    mp.set_units(project["unit"])
    return {"globalError": None, "pieces": evaluations, "seams": seams}


def _sheet_piece_result(ctx: _ProjectEvaluator, project: dict, piece: dict):
    mp.set_units(project["unit"])
    result, _ = ctx.build_final_result(piece)
    return result


def _project_sheet_defs(project: dict) -> list[dict]:
    sheets = project.get("sheets")
    if isinstance(sheets, list) and sheets:
        return [item for item in sheets if isinstance(item, dict)]
    legacy = project.get("sheet")
    if isinstance(legacy, dict):
        return [legacy]
    return []


def _select_sheet_def(project: dict, sheet_id: str | None) -> dict:
    sheets = _project_sheet_defs(project)
    if not sheets:
        raise EditorError("Project has no sheets", path="sheets", code="validation")
    if sheet_id:
        for item in sheets:
            if item.get("id") == sheet_id:
                return item
        raise EditorError(f"Sheet {sheet_id!r} not found", path="sheet", code="reference")
    return sheets[0]


def _build_sheet(project: dict, sheet_id: str | None = None):
    """Return (sheet, added, errors, warnings, global_scope, pieces_by_id, sheet_def, fixed)."""
    mp.set_units(project["unit"])
    global_scope = _evaluate_variables(project.get("variables", []), scope_name="variables")
    pieces_by_id = {piece["id"]: piece for piece in project.get("pieces", [])}
    ctx = _ProjectEvaluator(project, global_scope)
    sheet_def = _select_sheet_def(project, sheet_id)
    cfg = sheet_def["settings"]
    size_cfg = sheet_def.get("size") or {}
    fixed = size_cfg.get("mode") == "fixed"
    fixed_width = None
    fixed_height = None
    if fixed:
        try:
            fixed_width = float(size_cfg.get("width"))
            fixed_height = float(size_cfg.get("height"))
        except (TypeError, ValueError):
            raise EditorError(
                "Fixed sheet width and height must be positive numbers",
                path="sheet.size",
                code="validation",
            ) from None
        if not (math.isfinite(fixed_width) and fixed_width > 0.0):
            raise EditorError(
                "Sheet width must be a positive number",
                path="sheet.size.width",
                code="validation",
            )
        if not (math.isfinite(fixed_height) and fixed_height > 0.0):
            raise EditorError(
                "Sheet height must be a positive number",
                path="sheet.size.height",
                code="validation",
            )
    sheet = mp.Sheet(
        width=fixed_width,
        height=fixed_height,
        margin=cfg["margin"],
        gap=cfg["gap"],
        title=sheet_def.get("title") or None,
        show_points=bool(cfg["showPoints"]),
        show_notches=bool(cfg["showNotches"]),
        notch_color=cfg["notchColor"],
        notch_overhang=cfg["notchOverhang"],
        show_edge_labels=bool(cfg["showEdgeLabels"]),
        edge_label_color=cfg["edgeLabelColor"],
        show_length_table=bool(cfg["showLengthTable"]),
        show_darts=bool(cfg["showDarts"]),
        show_fold_lines=bool(cfg.get("showFoldLines", True)),
        show_internal_seams=bool(cfg.get("showInternalSeams", True)),
        internal_seam_color=cfg.get("internalSeamColor", "#0f766e"),
        dart_color=cfg["dartColor"],
        calibration_square=bool(cfg["calibrationSquare"]),
        stitch_color=cfg["stitchColor"],
        cut_color=cfg["cutColor"],
        fold_color=cfg["foldColor"],
    )
    errors = []
    warnings = []
    added = []
    added_notes = []
    for instance in sheet_def.get("instances", []):
        ipath = f"sheet.instances.{instance['id']}"
        piece = pieces_by_id.get(instance["pieceId"])
        if piece is None:
            errors.append({"path": ipath, "message": "Piece definition no longer exists", "code": "reference"})
            continue
        try:
            result = _sheet_piece_result(ctx, project, piece)
        except EditorError as exc:
            errors.append(
                {
                    "path": f"{ipath}.pieceId",
                    "message": f"Piece '{piece.get('label') or piece.get('name')}': {exc.message}",
                    "code": exc.code,
                }
            )
            continue
        unique_name = f"{piece['name']}__{instance['id']}"
        try:
            placed_result = result.renamed(unique_name, label=result.label)
            sheet.add(
                placed_result,
                position=(instance["x"], instance["y"]),
                rotation=instance["rotation"],
                mirror=bool(instance["mirror"]),
            )
        except (ValueError, TypeError) as exc:
            errors.append({"path": ipath, "message": str(exc), "code": "library"})
            continue
        added.append(
            {
                "instanceId": instance["id"],
                "pieceId": piece["id"],
                "label": placed_result.label,
                "x": instance["x"],
                "y": instance["y"],
            }
        )
        for warning in result.warnings:
            warnings.append(f"{placed_result.label}: {warning}")

    notes_by_id = {note.get("id"): note for note in project.get("notes", []) if isinstance(note, dict)}
    for placement in sheet_def.get("notePlacements", []):
        npath = f"sheet.notePlacements.{placement.get('id', '?')}"
        note_def = notes_by_id.get(placement.get("noteId"))
        if note_def is None:
            errors.append(
                {
                    "path": npath,
                    "message": "Note definition no longer exists",
                    "code": "reference",
                }
            )
            continue
        override = placement.get("style") or {}
        base_style = note_def.get("style") or {}

        def pick(key, default):
            if key in override:
                return override[key]
            return base_style.get(key, default)

        list_style = pick("listStyle", "bullets")
        try:
            sheet.add_note(
                note_def.get("title", ""),
                [
                    (str(item.get("text", "")), bool(item.get("checked", False)))
                    for item in note_def.get("items", [])
                ],
                position=(float(placement.get("x", 0)), float(placement.get("y", 0))),
                rotation=float(placement.get("rotation", 0)),
                checklist=list_style == "checklist",
                show_title=bool(pick("showTitle", True)),
                font_size=float(pick("fontSize", 4.0)),
                width=float(pick("width", 80.0)),
                line_height=float(pick("lineHeight", 1.35)),
                color=str(pick("color", "#222222")),
            )
        except (ValueError, TypeError) as exc:
            errors.append({"path": npath, "message": str(exc), "code": "library"})
            continue
        added_notes.append(placement)
    mp.set_units(project["unit"])
    return (
        sheet,
        added,
        added_notes,
        errors,
        warnings,
        global_scope,
        pieces_by_id,
        sheet_def,
        fixed,
    )


def evaluate_sheet(payload: dict) -> dict:
    project = payload["project"]
    sheet_id = payload.get("sheetId")
    mp.set_units(project["unit"])
    try:
        sheet, added, added_notes, errors, warnings, _global, _pieces, _sheet_def, fixed = _build_sheet(
            project, sheet_id
        )
    except EditorError as exc:
        return {
            "empty": True,
            "sizeMode": "auto",
            "svg": None,
            "widthMm": 0.0,
            "heightMm": 0.0,
            "contentWidthMm": 0.0,
            "contentHeightMm": 0.0,
            "contentOriginMm": [0.0, 0.0],
            "marginMm": 0.0,
            "gapMm": 0.0,
            "placements": [],
            "notePlacements": [],
            "errors": [{"path": exc.path, "message": exc.message, "code": exc.code}],
            "warnings": [],
            "materialAreaMm2": 0.0,
            "sheetAreaMm2": 0.0,
            "utilization": 0.0,
        }
    margin_mm = float(sheet.margin)
    gap_mm = float(sheet.gap)
    size_mode = "fixed" if fixed else "auto"
    display = project["displayUnit"]
    if not added and not added_notes:
        if fixed:
            mp.set_units(display)
            _placed, sheet_w, sheet_h, content_w, content_h = sheet._layout()
            svg = sheet.to_svg()
            mp.set_units(project["unit"])
            sheet_area = float(sheet_w) * float(sheet_h)
            return {
                "empty": True,
                "sizeMode": size_mode,
                "svg": svg,
                "widthMm": float(sheet_w),
                "heightMm": float(sheet_h),
                "contentWidthMm": float(content_w),
                "contentHeightMm": float(content_h),
                "contentOriginMm": [0.0, 0.0],
                "marginMm": margin_mm,
                "gapMm": gap_mm,
                "placements": [],
                "notePlacements": [],
                "errors": errors,
                "warnings": warnings,
                "materialAreaMm2": 0.0,
                "sheetAreaMm2": sheet_area,
                "utilization": 0.0,
            }
        return {
            "empty": True,
            "sizeMode": size_mode,
            "svg": None,
            "widthMm": 0.0,
            "heightMm": 0.0,
            "contentWidthMm": 0.0,
            "contentHeightMm": 0.0,
            "contentOriginMm": [margin_mm, margin_mm],
            "marginMm": margin_mm,
            "gapMm": gap_mm,
            "placements": [],
            "notePlacements": [],
            "errors": errors,
            "warnings": warnings,
            "materialAreaMm2": 0.0,
            "sheetAreaMm2": 0.0,
            "utilization": 0.0,
        }
    mp.set_units(display)
    placed, sheet_w, sheet_h, content_w, content_h = sheet._layout()
    svg = sheet.to_svg()
    mp.set_units(project["unit"])
    if fixed:
        content_origin_x = 0.0
        content_origin_y = 0.0
    elif added:
        first_low = placed[0].low + placed[0].shift
        content_origin_x = float(first_low[0]) - float(mp.to_mm(float(added[0]["x"])))
        content_origin_y = float(first_low[1]) - float(mp.to_mm(float(added[0]["y"])))
    else:
        first_note = sheet.placed_notes[0]
        content_origin_x = float(first_note.anchor[0]) - float(
            mp.to_mm(float(added_notes[0]["x"]))
        )
        content_origin_y = float(first_note.anchor[1]) - float(
            mp.to_mm(float(added_notes[0]["y"]))
        )
    placements = []
    material_area = 0.0
    for item, instance in zip(placed, added):
        low = item.low + item.shift
        high = item.high + item.shift
        material_area += float(mp.piece_material_area_mm2(item.result))
        placements.append(
            {
                "instanceId": instance["instanceId"],
                "pieceId": instance["pieceId"],
                "lowMm": [float(low[0]), float(low[1])],
                "highMm": [float(high[0]), float(high[1])],
                "widthMm": float(high[0] - low[0]),
                "heightMm": float(high[1] - low[1]),
                "label": instance["label"],
                "cutPathsMm": _local_cut_paths_mm(item.result, item.result.bounds[0]),
                "boundsPointsMm": _local_bounds_points_mm(item.result, item.result.bounds[0]),
            }
        )
        if fixed:
            if (
                float(low[0]) < -1e-6
                or float(low[1]) < -1e-6
                or float(high[0]) > float(sheet_w) + 1e-6
                or float(high[1]) > float(sheet_h) + 1e-6
            ):
                warnings.append(
                    f"{instance['label']}: extends outside the fixed sheet and is clipped"
                )
    note_placements = []
    for note in sheet.placed_notes:
        definition = added_notes[note.index] if note.index < len(added_notes) else {}
        note_id = definition.get("noteId", "")
        note_label = note.spec.title or "Note"
        note_placements.append(
            {
                "id": definition.get("id", f"note_{note.index}"),
                "noteId": note_id,
                "label": note_label,
                "anchorXMm": float(note.anchor[0]),
                "anchorYMm": float(note.anchor[1]),
                "widthMm": float(note.spec.width),
                "heightMm": float(note.spec.height),
                "rotation": float(note.spec.rotation),
                "index": note.index,
            }
        )
        if fixed:
            if (
                float(note.low[0]) < -1e-6
                or float(note.low[1]) < -1e-6
                or float(note.high[0]) > float(sheet_w) + 1e-6
                or float(note.high[1]) > float(sheet_h) + 1e-6
            ):
                warnings.append(
                    f"Note “{note_label}”: extends outside the fixed sheet and is clipped"
                )
    sheet_area = float(sheet_w) * float(sheet_h)
    return {
        "empty": False,
        "sizeMode": size_mode,
        "svg": svg,
        "widthMm": float(sheet_w),
        "heightMm": float(sheet_h),
        "contentWidthMm": float(content_w),
        "contentHeightMm": float(content_h),
        "contentOriginMm": [content_origin_x, content_origin_y],
        "marginMm": margin_mm,
        "gapMm": gap_mm,
        "placements": placements,
        "notePlacements": note_placements,
        "errors": errors,
        "warnings": warnings,
        "materialAreaMm2": material_area,
        "sheetAreaMm2": sheet_area,
        "utilization": material_area / sheet_area if sheet_area > 0 else 0.0,
    }


def _roll_piece_result(ctx: _ProjectEvaluator, project: dict, piece: dict):
    return _sheet_piece_result(ctx, project, piece)


def _build_roll(project: dict, roll: dict):
    """Return (layout_or_None, placements, errors, warnings, width_mm, spacing_mm, selected results)."""
    mp.set_units(project["unit"])
    global_scope = _evaluate_variables(project.get("variables", []), scope_name="variables")
    pieces_by_id = {piece["id"]: piece for piece in project.get("pieces", [])}
    ctx = _ProjectEvaluator(project, global_scope)
    cache = ctx
    placements = []
    errors = []
    warnings = []
    selected_results = []
    for index, placement in enumerate(roll.get("placements", [])):
        ppath = f"placements[{index}]"
        piece = pieces_by_id.get(placement["pieceId"])
        if piece is None:
            errors.append({"path": f"{ppath}.pieceId", "message": "Piece definition no longer exists", "code": "reference"})
            continue
        try:
            result = _roll_piece_result(ctx, project, piece)
        except EditorError as exc:
            errors.append(
                {
                    "path": f"{ppath}.pieceId",
                    "message": f"Piece '{piece.get('label') or piece.get('name')}': {exc.message}",
                    "code": exc.code,
                }
            )
            continue
        try:
            fp = mp.FabricPlacement(
                result,
                x=placement["x"],
                y=placement["y"],
                rotation=placement["rotation"],
                mirror=bool(placement["mirror"]),
                index=index,
                row=0,
            )
        except (ValueError, TypeError) as exc:
            errors.append({"path": ppath, "message": str(exc), "code": "library"})
            continue
        placements.append((fp, placement["id"], piece["id"]))
        selected_results.append(result)
        if bool(roll.get("lockGrainline")) and result.grainline is not None:
            rotation_mod = abs((float(fp.rotation) + 180.0) % 360.0 - 180.0)
            if rotation_mod > 1e-6 and abs(rotation_mod - 180.0) > 1e-6:
                warnings.append(
                    f"{placement['id']}: '{result.label}' is rotated {fp.rotation:g} deg although grainline lock is on"
                )
    width_mm = float(mp.to_mm(float(roll.get("width", 0))))
    spacing_mm = float(mp.to_mm(float(roll.get("spacing", 0))))
    layout = None
    valid = False
    if placements and not errors:
        try:
            layout = mp.FabricLayout.from_placements(
                roll["width"], [item[0] for item in placements], spacing=roll.get("spacing", 0)
            )
            valid = True
        except (ValueError, TypeError) as exc:
            errors.append({"path": "roll", "message": str(exc), "code": "library"})
    mp.set_units(project["unit"])
    return layout, placements, errors, warnings, width_mm, spacing_mm, selected_results, pieces_by_id, global_scope, cache


def _roll_stats(layout, placements, width_mm: float):
    if layout is not None:
        return (
            float(layout.length),
            float(layout.area_mm2),
            float(layout.material_area_mm2),
            float(layout.utilization),
        )
    if placements:
        length = max(float(fp.high[1]) for fp, _aid, _pid in placements)
        material = sum(float(mp.piece_material_area_mm2(fp.original)) for fp, _aid, _pid in placements)
        area = width_mm * length
        return length, area, material, (material / area if area > 0 else 0.0)
    return 0.0, 0.0, 0.0, 0.0


def _roll_eval_from_data(project: dict, roll: dict, layout, placements, errors, warnings, width_mm: float, spacing_mm: float) -> dict:
    empty = not placements and not errors
    length, area, material, utilization = _roll_stats(layout, placements, width_mm)
    svg = None
    if layout is not None:
        mp.set_units(project["displayUnit"])
        try:
            # The editor preview page matches the roll rectangle exactly
            # (origin 0,0, width = roll width, no footer/info margin).
            svg = layout.to_svg_string(title=roll.get("name") or None, margin=0, show_info=False)
        finally:
            mp.set_units(project["unit"])
    records = []
    for fp, _aid, piece_id in placements:
        records.append(
            {
                "id": _aid,
                "pieceId": piece_id,
                "lowMm": [float(fp.low[0]), float(fp.low[1])],
                "highMm": [float(fp.high[0]), float(fp.high[1])],
                "widthMm": float(fp.width),
                "heightMm": float(fp.height),
                "rotation": float(fp.rotation),
                "mirror": bool(fp.mirror),
                "grainline": fp.original.grainline,
                "cutPathsMm": _local_cut_paths_mm(fp.result, fp.result.bounds[0]),
                "boundsPointsMm": _local_bounds_points_mm(fp.result, fp.result.bounds[0]),
            }
        )
    return {
        "rollId": roll["id"],
        "empty": bool(empty),
        "valid": bool(layout is not None or empty),
        "svg": svg,
        "widthMm": width_mm,
        "lengthMm": length,
        "spacingMm": spacing_mm,
        "marginMm": 15.0,
        "areaMm2": area,
        "materialAreaMm2": material,
        "utilization": utilization,
        "placements": records,
        "errors": errors,
        "warnings": warnings,
    }


def evaluate_roll(payload: dict) -> dict:
    project = payload["project"]
    roll_id = payload.get("rollId")
    roll = next((item for item in project.get("rolls", []) if item["id"] == roll_id), None)
    if roll is None:
        raise EditorError(f"Roll {roll_id!r} not found", path="roll", code="reference")
    mp.set_units(project["unit"])
    (
        layout,
        placements,
        errors,
        warnings,
        width_mm,
        spacing_mm,
        _results,
        _pieces,
        _global,
        _cache,
    ) = _build_roll(project, roll)
    return _roll_eval_from_data(project, roll, layout, placements, errors, warnings, width_mm, spacing_mm)


def auto_layout_roll(payload: dict) -> dict:
    project = payload["project"]
    roll_id = payload.get("rollId")
    roll = next((item for item in project.get("rolls", []) if item["id"] == roll_id), None)
    if roll is None:
        raise EditorError(f"Roll {roll_id!r} not found", path="roll", code="reference")
    mp.set_units(project["unit"])
    global_scope = _evaluate_variables(project.get("variables", []), scope_name="variables")
    pieces_by_id = {piece["id"]: piece for piece in project.get("pieces", [])}
    include = roll.get("includePieceIds")
    if include is None:
        piece_ids = [piece["id"] for piece in project.get("pieces", [])]
    else:
        piece_ids = [pid for pid in include if pid in pieces_by_id]
    if not piece_ids:
        raise EditorError("Select at least one piece for automatic layout", path="roll.includePieceIds", code="validation")
    ctx = _ProjectEvaluator(project, global_scope)
    copies = []
    mapping = {}
    friendly_names = {}
    for piece_id in piece_ids:
        piece = pieces_by_id[piece_id]
        try:
            result = _sheet_piece_result(ctx, project, piece)
        except EditorError as exc:
            raise EditorError(
                f"Piece '{piece.get('label') or piece.get('name')}': {exc.message}",
                path=exc.path,
                code=exc.code,
            ) from None
        count = max(1, int(result.quantity))
        for copy_index in range(count):
            unique_name = f"{piece['id']}__copy_{copy_index + 1}"
            copy = result.renamed(unique_name, label=result.label)
            copies.append(copy)
            mapping[unique_name] = piece_id
            friendly_names[unique_name] = piece.get("label") or piece.get("name") or "piece"
    try:
        mp.set_units(project["unit"])
        layout = mp.layout_fabric(
            copies,
            roll["width"],
            spacing=roll["spacing"],
            allow_rotation=bool(roll.get("allowRotation", True)),
            lock_grainline=bool(roll.get("lockGrainline", True)),
            use_quantity=False,
        )
    except (ValueError, TypeError) as exc:
        message = str(exc)
        for unique_name, friendly in friendly_names.items():
            message = message.replace(unique_name, friendly)
        raise EditorError(message, path="roll", code="library") from None
    mp.set_units(project["unit"])
    placements = []
    for fp in layout.placements:
        piece_id = mapping.get(fp.original.name)
        if piece_id is None:
            continue
        placements.append(
            {
                "pieceId": piece_id,
                "x": float(mp.from_mm(float(fp.low[0]))),
                "y": float(mp.from_mm(float(fp.low[1]))),
                "rotation": float(fp.rotation),
                "mirror": bool(fp.mirror),
            }
        )
    return {"placements": placements}


def _sheet_for_export(payload: dict):
    project = payload["project"]
    sheet_id = payload.get("sheetId")
    mp.set_units(project["unit"])
    sheet, added, added_notes, errors, warnings, _global, _pieces, sheet_def, _fixed = _build_sheet(
        project, sheet_id
    )
    if errors:
        raise EditorError(errors[0]["message"], path=errors[0].get("path"), code=errors[0].get("code", "error"))
    if not added and not added_notes:
        raise EditorError("Sheet has no pieces to export", path="sheet", code="validation")
    return project, sheet, sheet_def


def export_sheet_svg(payload: dict) -> str:
    project, sheet, _sheet_def = _sheet_for_export(payload)
    mp.set_units(project["displayUnit"])
    try:
        return sheet.to_svg()
    finally:
        mp.set_units(project["unit"])


def export_sheet_dxf(payload: dict) -> str:
    project, sheet, _sheet_def = _sheet_for_export(payload)
    mp.set_units(project["displayUnit"])
    try:
        return sheet.to_dxf(include_text=True)
    finally:
        mp.set_units(project["unit"])


def export_sheet_tiled(payload: dict) -> list[dict]:
    project, sheet, sheet_def = _sheet_for_export(payload)
    print_cfg = sheet_def["print"]
    mp.set_units(project["unit"])
    overlap_mm = float(mp.to_mm(float(print_cfg["overlap"])))
    margin_mm = float(mp.to_mm(float(print_cfg["printableMargin"])))
    page = print_cfg["page"]
    orientation = print_cfg["orientation"]
    mp.set_units(project["displayUnit"])
    try:
        pages = sheet.render_tiled_pages(
            page=page,
            orientation=orientation,
            overlap=mp.from_mm(overlap_mm),
            printable_margin=mp.from_mm(margin_mm),
        )
    finally:
        mp.set_units(project["unit"])
    return [
        {
            "index": page.index,
            "column": page.column,
            "row": page.row,
            "x0": float(page.x0),
            "y0": float(page.y0),
            "pageWidthMm": float(page.page_width),
            "pageHeightMm": float(page.page_height),
            "svg": page.svg or "",
        }
        for page in pages
    ]


def export_sheet_overview(payload: dict, kind: str) -> str:
    project, sheet, _sheet_def = _sheet_for_export(payload)
    mp.set_units(project["displayUnit"])
    try:
        overview = sheet.overview(use_quantity=True)
        return overview.to_csv_string() if kind == "csv" else overview.to_json_string()
    finally:
        mp.set_units(project["unit"])


def export_roll_svg(payload: dict) -> str:
    project = payload["project"]
    roll_id = payload.get("rollId")
    roll = next((item for item in project.get("rolls", []) if item["id"] == roll_id), None)
    if roll is None:
        raise EditorError(f"Roll {roll_id!r} not found", path="roll", code="reference")
    mp.set_units(project["unit"])
    layout, placements, errors, warnings, width_mm, spacing_mm, *_ = _build_roll(project, roll)
    if errors:
        raise EditorError(errors[0]["message"], path=errors[0].get("path"), code=errors[0].get("code", "error"))
    if not placements:
        raise EditorError("Roll has no placements to export", path="roll", code="validation")
    assert layout is not None
    mp.set_units(project["displayUnit"])
    try:
        return layout.to_svg_string(title=roll.get("name") or None)
    finally:
        mp.set_units(project["unit"])


def _handle(op: str, payload: dict):
    if op == "evaluateProject":
        return evaluate_project(payload)
    if op == "evaluateSheet":
        return evaluate_sheet(payload)
    if op == "evaluateRoll":
        return evaluate_roll(payload)
    if op == "autoLayoutRoll":
        return auto_layout_roll(payload)
    if op == "sheetSvg":
        return export_sheet_svg(payload)
    if op == "sheetDxf":
        return export_sheet_dxf(payload)
    if op == "sheetTiled":
        return export_sheet_tiled(payload)
    if op == "sheetOverviewCsv":
        return export_sheet_overview(payload, "csv")
    if op == "sheetOverviewJson":
        return export_sheet_overview(payload, "json")
    if op == "rollSvg":
        return export_roll_svg(payload)
    raise EditorError(f"Unknown worker operation {op!r}", code="protocol")


def handle(op: str, payload_json: str) -> str:
    try:
        payload = json.loads(payload_json) if payload_json else {}
    except Exception as exc:
        return json.dumps({"ok": False, "error": {"message": f"Invalid worker payload: {exc}", "code": "protocol"}})
    try:
        result = _handle(op, payload)
        return json.dumps({"ok": True, "result": result}, allow_nan=False)
    except EditorError as exc:
        return json.dumps(
            {
                "ok": False,
                "error": {"message": exc.message, "path": exc.path, "code": exc.code},
            },
            allow_nan=False,
        )
    except Exception as exc:
        return json.dumps(
            {
                "ok": False,
                "error": {"message": f"{type(exc).__name__}: {exc}", "code": "internal"},
            },
            allow_nan=False,
        )
