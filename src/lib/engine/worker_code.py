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


_POINT_REF_RE = re.compile(r"\[\s*([^\[\]]+?)\s*\]\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)")


class _PointCoordinateResolver:
    """Evaluate point x/y expressions, allowing references like [1].x and [1].y."""

    def __init__(self, piece: dict, scope: dict, prefix: str = ""):
        self.piece = piece
        self.scope = scope
        self.prefix = prefix
        self.points = list(piece.get("points", []))
        self.names: list[str] = []
        self.index_by_name: dict[str, int] = {}
        for index, point in enumerate(self.points):
            ppath = _sub(prefix, f"points[{index}]")
            name = str(point.get("name", "")).strip()
            if not name:
                raise EditorError("Point name must not be empty", path=_sub(ppath, "name"), code="validation")
            if name in self.index_by_name:
                raise EditorError(f"Duplicate point name {name!r}", path=_sub(ppath, "name"), code="validation")
            self.names.append(name)
            self.index_by_name[name] = index
        self.prepared: dict[tuple[int, str], tuple[object, list[tuple[int, str]], str]] = {}
        self.compile_errors: dict[tuple[int, str], EditorError] = {}
        self.token_labels: dict[str, str] = {}
        prefix_base = "pt_ref_"
        synthetic_prefix = prefix_base
        suffix = 1
        while any(str(key).startswith(synthetic_prefix) for key in scope):
            synthetic_prefix = f"{prefix_base}{suffix}_"
            suffix += 1
        self.synthetic_prefix = synthetic_prefix
        self._compile_all()
        self.memo: dict[tuple[int, str], float] = {}
        self._visiting: list[tuple[int, str]] = []

    def _compile_all(self) -> None:
        for index, point in enumerate(self.points):
            for axis in ("x", "y"):
                path = _sub(_sub(self.prefix, f"points[{index}]"), axis)
                raw = point.get(axis, "")
                refs: list[tuple[int, str]] = []
                translated = raw
                if isinstance(raw, str):
                    def replace(match):
                        ref_name = match.group(1).strip()
                        ref_axis = match.group(2).lower()
                        if ref_axis not in ("x", "y"):
                            raise EditorError(
                                f"Point reference [{ref_name}].{match.group(2)} must use .x or .y",
                                path=path,
                                code="expression",
                            )
                        if ref_name not in self.index_by_name:
                            raise EditorError(
                                f"Unknown point {ref_name!r} in reference [{ref_name}].{ref_axis}",
                                path=path,
                                code="expression",
                            )
                        ref_index = self.index_by_name[ref_name]
                        synthetic = f"{self.synthetic_prefix}{ref_index}_{ref_axis}"
                        self.token_labels[synthetic] = f"[{ref_name}].{ref_axis}"
                        refs.append((ref_index, ref_axis))
                        return synthetic
                    try:
                        translated = _POINT_REF_RE.sub(replace, raw)
                    except EditorError as exc:
                        self.compile_errors[(index, axis)] = exc
                        refs = []
                self.prepared[(index, axis)] = (translated, refs, path)

    def _label(self, key: tuple[int, str]) -> str:
        return f"[{self.names[key[0]]}].{key[1]}"

    def _translate_error(self, message: str) -> str:
        for synthetic, label in self.token_labels.items():
            message = message.replace(synthetic, label)
        return message

    def resolve(self, index: int, axis: str) -> float:
        key = (index, axis)
        if key in self.memo:
            return self.memo[key]
        if key in self._visiting:
            cycle_start = self._visiting.index(key)
            cycle = self._visiting[cycle_start:] + [key]
            chain = " -> ".join(self._label(item) for item in cycle)
            path = self.prepared[key][2]
            raise EditorError(f"Circular point reference: {chain}", path=path, code="expression")
        if key in self.compile_errors:
            raise self.compile_errors[key]
        translated, refs, path = self.prepared[key]
        self._visiting.append(key)
        try:
            raw = self.points[index].get(axis, "")
            if raw is None or (isinstance(raw, str) and not raw.strip()):
                raise EditorError(f"{axis} is required", path=path, code="expression")
            local_scope = dict(self.scope)
            for ref_index, ref_axis in refs:
                value = self.resolve(ref_index, ref_axis)
                local_scope[f"{self.synthetic_prefix}{ref_index}_{ref_axis}"] = value
            try:
                number = mp.evaluate_expression(translated, local_scope)
            except mp.ExpressionError as exc:
                raise EditorError(self._translate_error(str(exc)), path=path, code="expression") from None
            value = float(number)
        finally:
            if self._visiting and self._visiting[-1] == key:
                self._visiting.pop()
        self.memo[key] = value
        return value

    def evaluate_all(self) -> list[dict]:
        raw_points = []
        for index, point in enumerate(self.points):
            x_mm = float(mp.to_mm(self.resolve(index, "x")))
            y_mm = float(mp.to_mm(self.resolve(index, "y")))
            raw_points.append(
                {
                    "id": point["id"],
                    "name": self.names[index],
                    "xMm": x_mm,
                    "yMm": y_mm,
                }
            )
        return raw_points

    def evaluate_best_effort(self) -> list[dict]:
        raw_points = []
        for index, point in enumerate(self.points):
            try:
                x_mm = float(mp.to_mm(self.resolve(index, "x")))
                y_mm = float(mp.to_mm(self.resolve(index, "y")))
            except EditorError:
                continue
            raw_points.append(
                {
                    "id": point["id"],
                    "name": self.names[index],
                    "xMm": x_mm,
                    "yMm": y_mm,
                }
            )
        return raw_points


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
    project: dict,
    piece: dict,
    global_scope: dict,
    pieces_by_id: dict,
    *,
    prefix: str = "",
    include_ops: bool = True,
    visiting: frozenset | None = None,
    _nested: bool = False,
):
    visiting = visiting or frozenset()
    piece_id = piece.get("id", "")
    base = piece.get("name", "") or "piece"
    if not isinstance(base, str) or not base.strip():
        raise EditorError("Piece name must not be empty", path=_sub(prefix, "name"), code="validation")

    try:
        scope = _evaluate_variables(
            piece.get("localVariables", []),
            base=global_scope,
            scope_name=_sub(prefix, "localVariables"),
        )
    except EditorError:
        raise

    # Points (coordinates may reference other points as [name].x / [name].y)
    points_spec = {}
    points_by_id = {}
    points_by_name = {}
    raw_points = _PointCoordinateResolver(piece, scope, prefix).evaluate_all()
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
    corner_radius = _optional_num_expr(
        start.get("cornerRadius", ""), scope, _sub(start_path, "cornerRadius"), length=True
    )
    corner_allowance = _optional_num_expr(
        start.get("cornerAllowance", ""), scope, _sub(start_path, "cornerAllowance"), length=True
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
            raise EditorError("folds must be a list of width expressions", path=_sub(cpath, "folds"), code="validation")
        folds_spec = []
        for fold_index, fold_expr in enumerate(raw_folds):
            fpath = _sub(cpath, f"folds[{fold_index}]")
            width = _num_expr(fold_expr, scope, fpath, length=True, name="Fold width")
            if width <= 0.0:
                raise EditorError("Fold width must be positive", path=fpath, code="validation")
            folds_spec.append(float(width))
        if folds_spec:
            allowance = float(sum(folds_spec))
        else:
            allowance = _num_expr(
                conn.get("allowance", "0"), scope, _sub(cpath, "allowance"), length=True, default="0"
            )
        c_radius = _optional_num_expr(conn.get("cornerRadius", ""), scope, _sub(cpath, "cornerRadius"), length=True)
        c_allowance = _optional_num_expr(
            conn.get("cornerAllowance", ""), scope, _sub(cpath, "cornerAllowance"), length=True
        )
        notches_spec = []
        for notch_index, notch in enumerate(conn.get("notches", [])):
            npath = _sub(cpath, f"notches[{notch_index}]")
            mode = notch.get("mode", "at")
            value = _num_expr(
                notch.get("value", ""), scope, _sub(npath, "value"), length=(mode == "distance"), name="value"
            )
            if mode == "at":
                notches_spec.append({"at": value, "distance": None, "label": _label(notch.get("label", ""))})
            else:
                notches_spec.append({"at": None, "distance": value, "label": _label(notch.get("label", ""))})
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

        if kind in ("line", "parabola", "catenary", "tangent_arc", "biarc", "arc", "polyline", "spline", "arc3"):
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
                raise EditorError("Choose at least one target point", path=_sub(cpath, "toPointIds"), code="validation")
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
                bend = _num_expr(
                    conn.get("bendRadius", "0"),
                    scope,
                    _sub(cpath, "bendRadius"),
                    length=True,
                    default="0",
                )
                if bend < 0:
                    raise EditorError(
                        "Bend radius must not be negative",
                        path=_sub(cpath, "bendRadius"),
                        code="validation",
                    )
                params["bend_radius"] = bend
            elif kind == "spline":
                tension = _num_expr(
                    conn.get("tension", "0.5"),
                    scope,
                    _sub(cpath, "tension"),
                    default="0.5",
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
            params["sag"] = _num_expr(conn.get("sag", ""), scope, _sub(cpath, "sag"), length=True, name="sag")
        elif kind == "biarc":
            split = _num_expr(conn.get("split", "0.5"), scope, _sub(cpath, "split"), default="0.5")
            if not 0.0 < split < 1.0:
                raise EditorError("split must be strictly between 0 and 1", path=_sub(cpath, "split"), code="validation")
            params["split"] = split
        elif kind == "arc":
            radius = _optional_num_expr(conn.get("arcRadius", ""), scope, _sub(cpath, "arcRadius"), length=True)
            if radius is not None and radius <= 0.0:
                raise EditorError("Arc radius must be positive", path=_sub(cpath, "arcRadius"), code="validation")
            side = conn.get("arcSide") or "left"
            if side not in ("left", "right"):
                raise EditorError("Arc side must be left or right", path=_sub(cpath, "arcSide"), code="validation")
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
    _seam_kinds = {"line", "polyline", "spline", "arc", "arc3", "parabola", "catenary"}
    _seam_required = {"line": 2, "arc": 2, "parabola": 2, "catenary": 2, "arc3": 3}
    for seam_index, seam_def in enumerate(piece.get("internalSeams", [])):
        spath = _sub(prefix, f"internalSeams[{seam_index}]")
        seam_kind = seam_def.get("kind", "spline")
        if seam_kind not in _seam_kinds:
            raise EditorError(f"Unknown internal seam kind {seam_kind!r}", path=_sub(spath, "kind"), code="validation")
        raw_nodes = seam_def.get("nodes", [])
        if not isinstance(raw_nodes, list):
            raise EditorError("Internal seam nodes must be a list", path=_sub(spath, "nodes"), code="validation")
        if seam_kind in _seam_required and len(raw_nodes) != _seam_required[seam_kind]:
            raise EditorError(
                f"{seam_kind} seam needs exactly {_seam_required[seam_kind]} nodes",
                path=_sub(spath, "nodes"),
                code="validation",
            )
        if len(raw_nodes) < 2:
            raise EditorError("Internal seam needs at least two nodes", path=_sub(spath, "nodes"), code="validation")
        seam_nodes_spec = []
        for node_index, node in enumerate(raw_nodes):
            npath = _sub(spath, f"nodes[{node_index}]")
            nx = _num_expr(node.get("x", ""), scope, _sub(npath, "x"), length=True, name="x")
            ny = _num_expr(node.get("y", ""), scope, _sub(npath, "y"), length=True, name="y")
            seam_nodes_spec.append([nx, ny])
        seam_params = {}
        if seam_kind == "polyline":
            bend = _num_expr(
                seam_def.get("bendRadius", "0"), scope, _sub(spath, "bendRadius"), length=True, default="0"
            )
            if bend < 0.0:
                raise EditorError("Bend radius must not be negative", path=_sub(spath, "bendRadius"), code="validation")
            seam_params["bend_radius"] = bend
        elif seam_kind == "spline":
            tension = _num_expr(seam_def.get("tension", "0.5"), scope, _sub(spath, "tension"), default="0.5")
            if not 0.0 <= tension <= 1.0:
                raise EditorError("Tension must be between 0 and 1", path=_sub(spath, "tension"), code="validation")
            seam_params["tension"] = tension
        elif seam_kind in ("parabola", "catenary"):
            seam_params["sag"] = _num_expr(
                seam_def.get("sag", ""), scope, _sub(spath, "sag"), length=True, name="sag"
            )
        elif seam_kind == "arc":
            radius = _optional_num_expr(seam_def.get("arcRadius", ""), scope, _sub(spath, "arcRadius"), length=True)
            if radius is not None and radius <= 0.0:
                raise EditorError("Arc radius must be positive", path=_sub(spath, "arcRadius"), code="validation")
            side = seam_def.get("arcSide") or "left"
            if side not in ("left", "right"):
                raise EditorError("Arc side must be left or right", path=_sub(spath, "arcSide"), code="validation")
            seam_params = {"radius": radius, "side": side, "large_arc": bool(seam_def.get("arcLarge", False))}
        seam_notches = []
        for notch_index, notch in enumerate(seam_def.get("notches", [])):
            npath = _sub(spath, f"notches[{notch_index}]")
            mode = notch.get("mode", "at")
            value = _num_expr(
                notch.get("value", ""), scope, _sub(npath, "value"), length=(mode == "distance"), name="value"
            )
            if mode == "at":
                seam_notches.append({"at": value, "distance": None, "label": _label(notch.get("label", ""))})
            else:
                seam_notches.append({"at": None, "distance": value, "label": _label(notch.get("label", ""))})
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
    for index, hole in enumerate(piece.get("holes", [])):
        hpath = _sub(prefix, f"holes[{index}]")
        allowance = _optional_num_expr(hole.get("allowance", ""), scope, _sub(hpath, "allowance"), length=True)
        h_label = _label(hole.get("label", ""))
        join_style = hole.get("joinStyle") or None
        miter_limit = _optional_num_expr(hole.get("miterLimit", ""), scope, _sub(hpath, "miterLimit"))
        kind = hole.get("kind")
        if kind == "polygon":
            polygon = []
            for point_index, point in enumerate(hole.get("points", [])):
                ppath = _sub(hpath, f"points[{point_index}]")
                x_mm = _num_expr(point.get("x", ""), scope, _sub(ppath, "x"), length=True, name="x")
                y_mm = _num_expr(point.get("y", ""), scope, _sub(ppath, "y"), length=True, name="y")
                polygon.append([x_mm, y_mm])
            contour = {"kind": "polygon", "points": polygon}
        elif kind == "piece":
            target_id = hole.get("pieceId")
            if not target_id:
                raise EditorError("Choose a contour piece", path=_sub(hpath, "pieceId"), code="validation")
            if target_id not in pieces_by_id:
                raise EditorError("Contour piece does not exist", path=_sub(hpath, "pieceId"), code="validation")
            if target_id in visiting or target_id == piece_id:
                raise EditorError("Cyclic hole contour reference", path=_sub(hpath, "pieceId"), code="validation")
            target = pieces_by_id[target_id]
            if target.get("operations") or target.get("annotations"):
                raise EditorError(
                    "Hole contour piece cannot have post-build operations or annotations",
                    path=_sub(hpath, "pieceId"),
                    code="validation",
                )
            nested_spec, _ = _build_piece_spec(
                project,
                target,
                global_scope,
                pieces_by_id,
                prefix=_sub(hpath, "contour"),
                include_ops=False,
                visiting=visiting | {piece_id},
                _nested=True,
            )
            contour = {"kind": "piece", "spec": nested_spec}
        else:
            raise EditorError("Hole kind must be polygon or piece", path=_sub(hpath, "kind"), code="validation")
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
        raise EditorError("join_style must be 'miter', 'bevel' or 'round'", path=_sub(spath, "joinStyle"), code="validation")
    offset_side = settings.get("offsetSide", "left")
    miter_unequal_allowances = bool(settings.get("miterUnequalAllowances", False))
    if offset_side not in ("left", "right"):
        raise EditorError("offset_side must be 'left' or 'right'", path=_sub(spath, "offsetSide"), code="validation")
    miter_limit = _num_expr(settings.get("miterLimit", "4"), scope, _sub(spath, "miterLimit"), default="4")
    if miter_limit <= 1.0:
        raise EditorError("miter_limit must be greater than 1", path=_sub(spath, "miterLimit"), code="validation")
    # tolerance is always in millimetres, never scaled by the project unit
    tolerance = _num_expr(settings.get("tolerance", "0.02"), scope, _sub(spath, "tolerance"), default="0.02")
    if tolerance <= 0.0:
        raise EditorError("tolerance must be a positive number of mm", path=_sub(spath, "tolerance"), code="validation")

    # Metadata
    metadata = piece.get("metadata") or {}
    mpath = _sub(prefix, "metadata")
    quantity = metadata.get("quantity", 1)
    if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity < 1:
        raise EditorError("Quantity must be a positive integer", path=_sub(mpath, "quantity"), code="validation")
    grainline = metadata.get("grainline") or None
    if grainline not in (None, "vertical", "horizontal"):
        raise EditorError("grainline must be vertical, horizontal or empty", path=_sub(mpath, "grainline"), code="validation")

    # Post-build operations
    operations_spec = []
    if include_ops:
        for index, op in enumerate(piece.get("operations", [])):
            opath = _sub(prefix, f"operations[{index}]")
            kind = op.get("type")
            if kind == "add_notch":
                mode = op.get("mode", "at")
                value = _num_expr(
                    op.get("value", ""), scope, _sub(opath, "value"), length=(mode == "distance"), name="value"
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
                mode = op.get("mode", "at")
                value = _num_expr(
                    op.get("value", ""), scope, _sub(opath, "value"), length=(mode == "distance"), name="value"
                )
                width = _num_expr(op.get("width", ""), scope, _sub(opath, "width"), length=True, name="width")
                apex_mode = op.get("apexMode", "depth")
                if apex_mode == "depth":
                    depth = _num_expr(op.get("depth", ""), scope, _sub(opath, "depth"), length=True, name="depth")
                    apex = None
                else:
                    depth = None
                    apex = [
                        _num_expr(op.get("apexX", ""), scope, _sub(opath, "apexX"), length=True, name="apex x"),
                        _num_expr(op.get("apexY", ""), scope, _sub(opath, "apexY"), length=True, name="apex y"),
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
                    raise EditorError("axis must be 'x' or 'y'", path=_sub(opath, "axis"), code="validation")
                at = _num_expr(op.get("at", "0"), scope, _sub(opath, "at"), length=True, default="0")
                operations_spec.append({"type": kind, "axis": axis, "at": at})
            elif kind == "rotate":
                angle = _num_expr(op.get("angle", ""), scope, _sub(opath, "angle"), name="angle")
                origin = [
                    _num_expr(op.get("originX", "0"), scope, _sub(opath, "originX"), length=True, default="0"),
                    _num_expr(op.get("originY", "0"), scope, _sub(opath, "originY"), length=True, default="0"),
                ]
                operations_spec.append({"type": "rotate", "angle": angle, "origin": origin})
            elif kind == "translate":
                dx = _num_expr(op.get("dx", "0"), scope, _sub(opath, "dx"), length=True, default="0")
                dy = _num_expr(op.get("dy", "0"), scope, _sub(opath, "dy"), length=True, default="0")
                operations_spec.append({"type": "translate", "dx": dx, "dy": dy})
            elif kind == "rename":
                name = _nonempty(op.get("name", ""))
                if not name:
                    raise EditorError("name is required", path=_sub(opath, "name"), code="validation")
                operations_spec.append({"type": "rename", "name": name, "label": _label(op.get("label", ""))})
            else:
                raise EditorError(f"Unknown operation type {kind!r}", path=_sub(opath, "type"), code="validation")

    # Free annotations
    annotations_spec = []
    if include_ops:
        for index, ann in enumerate(piece.get("annotations", [])):
            apath = _sub(prefix, f"annotations[{index}]")
            x_mm = _num_expr(ann.get("x", ""), scope, _sub(apath, "x"), length=True, name="x")
            y_mm = _num_expr(ann.get("y", ""), scope, _sub(apath, "y"), length=True, name="y")
            size_value = ann.get("size", "")
            if size_value is None or (isinstance(size_value, str) and not size_value.strip()):
                size_mm = None
            else:
                size_mm = _num_expr(size_value, scope, _sub(apath, "size"), length=True, name="size")
            rotation = _num_expr(ann.get("rotation", "0"), scope, _sub(apath, "rotation"), default="0")
            anchor = ann.get("anchor", "start")
            if anchor not in ("start", "middle", "end"):
                raise EditorError("anchor must be start, middle or end", path=_sub(apath, "anchor"), code="validation")
            color = ann.get("color", "#222222")
            if not isinstance(color, str) or not color.strip():
                raise EditorError("Color must not be empty", path=_sub(apath, "color"), code="validation")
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
    return spec, {"points": raw_points}


def _build_piece(project: dict, piece: dict, global_scope: dict, pieces_by_id: dict):
    """Build one piece; raises EditorError with editor-field paths."""
    prefix = ""
    spec, info = _build_piece_spec(project, piece, global_scope, pieces_by_id, prefix=prefix)
    try:
        result = mp.build_from_spec(spec)
    except mp.PieceSpecError as exc:
        old_path = exc.path or "build"
        reason = str(exc)
        if old_path and reason.startswith(old_path + ": "):
            reason = reason[len(old_path) + 1 :]
        raise EditorError(reason, path=_map_spec_path(exc.path or "build", piece), code="library") from None
    except ValueError as exc:
        raise EditorError(str(exc), path="build", code="library") from None
    return result, info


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


def _raw_points_for_error(piece: dict, global_scope: dict) -> list[dict]:
    """Best-effort evaluation of point coordinates for the overlay when building fails."""
    try:
        scope = _evaluate_variables(
            piece.get("localVariables", []),
            base=global_scope,
            scope_name="localVariables",
        )
    except EditorError:
        return []
    try:
        return _PointCoordinateResolver(piece, scope).evaluate_best_effort()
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


def _internal_seams_json(result) -> list[dict]:
    return [
        {
            "index": seam.index,
            "label": seam.label,
            "kind": seam.kind,
            "lengthMm": float(seam.length),
        }
        for seam in getattr(result, "internal_seams", [])
    ]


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


def _evaluate_piece(project: dict, piece: dict, global_scope: dict, pieces_by_id: dict) -> dict:
    mp.set_units(project["unit"])
    errors = []
    try:
        result, info = _build_piece(project, piece, global_scope, pieces_by_id)
    except EditorError as exc:
        raw_points = _raw_points_for_error(piece, global_scope)
        return {
            "ok": False,
            "errors": [{"path": exc.path, "message": exc.message, "code": exc.code}],
            "warnings": [],
            "preview": None,
            "evaluatedPoints": _points_in_base(project, raw_points),
            "edges": [],
            "internalSeams": [],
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
        "internalSeams": _internal_seams_json(result),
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
    evaluations = {}
    built = {}
    for piece in project.get("pieces", []):
        evaluation = _evaluate_piece(project, piece, global_scope, pieces_by_id)
        evaluations[piece["id"]] = evaluation
        if evaluation["ok"]:
            try:
                built[piece["id"]], _ = _build_piece(project, piece, global_scope, pieces_by_id)
            except EditorError:
                # Should not happen after _evaluate_piece succeeded; be defensive.
                pass
    seams = {}
    for seam in project.get("seams", []):
        seams[seam["id"]] = _evaluate_seam(seam, global_scope, built, pieces_by_id)
    mp.set_units(project["unit"])
    return {"globalError": None, "pieces": evaluations, "seams": seams}


def _sheet_piece_result(project, piece, global_scope, pieces_by_id, cache):
    if piece["id"] in cache:
        item = cache[piece["id"]]
        if isinstance(item, EditorError):
            raise item
        return item
    mp.set_units(project["unit"])
    try:
        result, _ = _build_piece(project, piece, global_scope, pieces_by_id)
    except EditorError as exc:
        cache[piece["id"]] = exc
        raise
    cache[piece["id"]] = result
    return result


def _build_sheet(project: dict):
    """Return (sheet, added, errors, warnings, global_scope) built under the base unit."""
    mp.set_units(project["unit"])
    global_scope = _evaluate_variables(project.get("variables", []), scope_name="variables")
    pieces_by_id = {piece["id"]: piece for piece in project.get("pieces", [])}
    sheet_def = project["sheet"]
    cfg = sheet_def["settings"]
    sheet = mp.Sheet(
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
    cache = {}
    for instance in sheet_def.get("instances", []):
        ipath = f"sheet.instances.{instance['id']}"
        piece = pieces_by_id.get(instance["pieceId"])
        if piece is None:
            errors.append({"path": ipath, "message": "Piece definition no longer exists", "code": "reference"})
            continue
        try:
            result = _sheet_piece_result(project, piece, global_scope, pieces_by_id, cache)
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
    mp.set_units(project["unit"])
    return sheet, added, errors, warnings, global_scope, pieces_by_id


def evaluate_sheet(payload: dict) -> dict:
    project = payload["project"]
    mp.set_units(project["unit"])
    try:
        sheet, added, errors, warnings, _global, _pieces = _build_sheet(project)
    except EditorError as exc:
        return {
            "empty": True,
            "svg": None,
            "widthMm": 0.0,
            "heightMm": 0.0,
            "contentWidthMm": 0.0,
            "contentHeightMm": 0.0,
            "contentOriginMm": [0.0, 0.0],
            "marginMm": 0.0,
            "gapMm": 0.0,
            "placements": [],
            "errors": [{"path": exc.path, "message": exc.message, "code": exc.code}],
            "warnings": [],
            "materialAreaMm2": 0.0,
            "sheetAreaMm2": 0.0,
            "utilization": 0.0,
        }
    margin_mm = float(sheet.margin)
    gap_mm = float(sheet.gap)
    if not added:
        return {
            "empty": True,
            "svg": None,
            "widthMm": 0.0,
            "heightMm": 0.0,
            "contentWidthMm": 0.0,
            "contentHeightMm": 0.0,
            "contentOriginMm": [margin_mm, margin_mm],
            "marginMm": margin_mm,
            "gapMm": gap_mm,
            "placements": [],
            "errors": errors,
            "warnings": warnings,
            "materialAreaMm2": 0.0,
            "sheetAreaMm2": 0.0,
            "utilization": 0.0,
        }
    display = project["displayUnit"]
    mp.set_units(display)
    placed, sheet_w, sheet_h, content_w, content_h = sheet._layout()
    svg = sheet.to_svg()
    mp.set_units(project["unit"])
    first_low = placed[0].low + placed[0].shift
    content_origin_x = float(first_low[0]) - float(mp.to_mm(float(added[0]["x"])))
    content_origin_y = float(first_low[1]) - float(mp.to_mm(float(added[0]["y"])))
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
    sheet_area = float(sheet_w) * float(sheet_h)
    return {
        "empty": False,
        "svg": svg,
        "widthMm": float(sheet_w),
        "heightMm": float(sheet_h),
        "contentWidthMm": float(content_w),
        "contentHeightMm": float(content_h),
        "contentOriginMm": [content_origin_x, content_origin_y],
        "marginMm": margin_mm,
        "gapMm": gap_mm,
        "placements": placements,
        "errors": errors,
        "warnings": warnings,
        "materialAreaMm2": material_area,
        "sheetAreaMm2": sheet_area,
        "utilization": material_area / sheet_area if sheet_area > 0 else 0.0,
    }


def _roll_piece_result(project, piece, global_scope, pieces_by_id, cache):
    return _sheet_piece_result(project, piece, global_scope, pieces_by_id, cache)


def _build_roll(project: dict, roll: dict):
    """Return (layout_or_None, placements, errors, warnings, width_mm, spacing_mm, selected results)."""
    mp.set_units(project["unit"])
    global_scope = _evaluate_variables(project.get("variables", []), scope_name="variables")
    pieces_by_id = {piece["id"]: piece for piece in project.get("pieces", [])}
    cache = {}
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
            result = _roll_piece_result(project, piece, global_scope, pieces_by_id, cache)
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
    cache = {}
    copies = []
    mapping = {}
    friendly_names = {}
    for piece_id in piece_ids:
        piece = pieces_by_id[piece_id]
        try:
            result = _sheet_piece_result(project, piece, global_scope, pieces_by_id, cache)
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
    mp.set_units(project["unit"])
    sheet, added, errors, warnings, _global, _pieces = _build_sheet(project)
    if errors:
        raise EditorError(errors[0]["message"], path=errors[0].get("path"), code=errors[0].get("code", "error"))
    if not added:
        raise EditorError("Sheet has no pieces to export", path="sheet", code="validation")
    return project, sheet


def export_sheet_svg(payload: dict) -> str:
    project, sheet = _sheet_for_export(payload)
    mp.set_units(project["displayUnit"])
    try:
        return sheet.to_svg()
    finally:
        mp.set_units(project["unit"])


def export_sheet_dxf(payload: dict) -> str:
    project, sheet = _sheet_for_export(payload)
    mp.set_units(project["displayUnit"])
    try:
        return sheet.to_dxf(include_text=True)
    finally:
        mp.set_units(project["unit"])


def export_sheet_tiled(payload: dict) -> list[dict]:
    project, sheet = _sheet_for_export(payload)
    print_cfg = project["sheet"]["print"]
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
    project, sheet = _sheet_for_export(payload)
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
