# Spec Delta: Dependencies map — V2.1

Status: implemented (2026-11-20, migration 0123_relation_types)

## Objective

Make the dependencies page easier to read and to edit (owner request, 2026-11-20).

## Current Behavior

All technologies on one circle with crossing lines; three relation types; links added from a side
panel with long dropdowns and a required reason.

## New Behavior (owner choices)

- Map: grouped network (B). Cards grouped by quadrant, sorted by ring; links coloured and dashed by
  type; hovering or focusing a card lights up its links and fades the rest.
- Focus view (C): selecting a card shows what it uses, what uses it, and related technologies.
- Linking: drag from a card's dot to another card, or "Add relationship" (searchable fields,
  grouped type buttons, sentence preview). Self links and duplicates are blocked; dependency loops
  and conflicting pairs are warned about.
- New relation types: built on, part of, alternative to, conflicts with.
- Reason: optional for relation changes (still logged); still required for review-date changes.

## Success Criteria

- Seven relation types accepted by `stewardship_upsert` and shown by `radar_relations_public`.
- Viewers see no link handles; editors can link by drag and by dialog.
- Map, focus view and list render with real data (render test) and all unit tests pass.
