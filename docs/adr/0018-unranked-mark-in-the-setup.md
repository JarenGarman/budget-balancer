# ADR 0018: An optional mark for items that the user has not ranked

- Status: accepted
- Date: 2026-12-23

## Context

The [sort-and-rank redesign](../design/2026-12-23-sort-and-rank-design.md) asks the user to rank the
items of each group on a tier board. For this, the app must know which items the user has not ranked
yet. The saved setup cannot say that. Each category has a `tier`, and the default is B. A B that the
user chose and the default B look the same.

The household shares one setup between devices, by link or file. Each open tab keeps its copy of the
app until a reload. Thus an old copy can read a setup that a new copy wrote. Commit `fc5d123` is the
last code before this change. Its schema drops a field that it does not know, and it rejects a category
with no `tier`. It rejects a setup with a higher version as `unsupported_version`.

## Decision

- `CategorySetup` gets one optional field, `unranked?: true`. The setup stays at version 1.
- While the mark is present, `tier` is `B`. The suggestion engine does not read the mark.
- The mark is present or absent. The schema accepts only `true`, so "ranked" has one form.
- When the user sets a tier, `withCategory` removes the mark, also if the tier stays B. The lock, the
  minimum and the planning amount do not change the mark.
- `laneOf` gives the place of an item on a board. An item that is locked and unranked is in the locked
  lane.
- A category with no mark counts as ranked. This includes each category that was saved before this
  change.

## Alternatives

- **An optional `tier`, absent while the item is unranked:** this needs no new field, and it makes a
  tier on an unranked item impossible. But an old copy of the app rejects the full setup as `invalid`.
  Each reader of `tier` must also handle the absent value.
- **Version 2 of the setup:** an old copy can then tell the user that the setup is from a newer
  version. But it cannot open the setup, although the mark is the only field that it does not know.
  The new app must also convert each version 1 setup.

## Consequences

- An old copy of the app reads an unranked item as B, which is the tier that the suggestions use. If
  that copy saves the setup, the marks are lost and those items count as ranked.
- In a setup that was saved before this change, the app cannot tell a B that the user chose from the
  default B.
- The schema does not check that `tier` is B while the mark is present. The app never writes another
  tier there. In a file that someone changed by hand, the board shows the item as unranked and the
  suggestions use its tier.
