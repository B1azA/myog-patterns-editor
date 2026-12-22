import { describe, expect, it } from "vitest";
import { createDefaultProject, createNote, validateProject, crossReferenceErrors } from "../../src/lib/project/schema";
import {
  createNoteItem,
  createSheetNotePlacement,
  deleteNoteFromProject,
  duplicateNoteDefinition,
} from "../../src/lib/project/mutations";

describe("notes and checklist lists", () => {
  it("defaults notes and sheet notePlacements for new and legacy projects", () => {
    const project = createDefaultProject("cm");
    expect(project.notes).toEqual([]);
    expect(project.sheets[0].notePlacements).toEqual([]);

    const raw = JSON.parse(JSON.stringify(project));
    delete raw.notes;
    delete raw.sheets[0].notePlacements;
    const result = validateProject(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.notes).toEqual([]);
    expect(result.project.sheets[0].notePlacements).toEqual([]);
  });

  it("validates placed notes with style overrides and reports missing references", () => {
    const project = createDefaultProject("cm");
    const note = createNote("cm", "Packing list");
    note.style.listStyle = "checklist";
    note.items = [createNoteItem("Tent"), createNoteItem("Stove", true)];
    project.notes.push(note);
    project.sheets[0].notePlacements.push({
      ...createSheetNotePlacement(note.id, 1.5, 2),
      rotation: 15,
      style: { fontSize: 0.6, color: "#aa0000", showTitle: false },
    });
    const valid = validateProject(JSON.parse(JSON.stringify(project)));
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(valid.project.notes[0].style.listStyle).toBe("checklist");
    expect(valid.project.sheets[0].notePlacements[0].style).toEqual({
      fontSize: 0.6,
      color: "#aa0000",
      showTitle: false,
    });

    const broken = structuredClone(project);
    broken.sheets[0].notePlacements[0].noteId = "missing";
    const errors = crossReferenceErrors(broken).join("\n");
    expect(errors).toMatch(/notePlacements\[0\]\.noteId: references missing note "missing"/);
  });

  it("duplicates note lists with fresh ids and deletes placements with the list", () => {
    const project = createDefaultProject("cm");
    const note = createNote("cm", "List");
    project.notes.push(note);
    const copy = duplicateNoteDefinition(note, project);
    expect(copy.id).not.toBe(note.id);
    expect(copy.title).toBe("List copy");
    expect(copy.items.every((item) => item.id !== note.items[0].id)).toBe(true);
    project.notes.push(copy);
    project.sheets[0].notePlacements.push(createSheetNotePlacement(note.id, 0, 0));
    project.sheets[0].notePlacements.push(createSheetNotePlacement(copy.id, 0, 5));
    deleteNoteFromProject(project, note.id);
    expect(project.notes.map((item) => item.id)).toEqual([copy.id]);
    expect(project.sheets[0].notePlacements.map((item) => item.noteId)).toEqual([copy.id]);
    expect(validateProject(JSON.parse(JSON.stringify(project))).ok).toBe(true);
  });
});
