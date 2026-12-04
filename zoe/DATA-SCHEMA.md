# Zoe guide data schema

All published data is static JSON. Schema version `1` is supported by `zoe/js/core.mjs`. Import rejects other versions; migrate a copy before importing a future schema. Keep a timestamped backup before migration. Matchup IDs are Data Dragon stable string IDs (`MonkeyKing`, `KSante`, `Kaisa`), independent of display names.

## Files

| File | Structure |
| --- | --- |
| `champions.json` | Array of `{id,key,name,title,classes,roles,primaryRole,icon,aliases}`. Riot `key` is a numeric identifier stored as a string. `classes` and lane `roles` are separate. |
| `matchups.json` | `{schemaVersion:1,matchups:{[championId]:record}}` |
| `presets.json` | `{schemaVersion:1,presets:[preset]}` |
| `metadata.json` | Author information, current patch, pinned asset version, target guide patch, last guide update and last metadata refresh. |
| `role-mappings.json` | `{schemaVersion:1,mappings:{[championId]:{roles,primaryRole,source,verifiedDate}},...}`. Refresh preserves existing mappings. |
| `game-assets.json` | Pinned verified item, rune tree, shard, summoner spell and champion ability catalogs plus Zoe splash. |
| `patch-history.json` | Sourced Zoe gameplay history, verification metadata and explicit coverage gaps. |
| `creators.json` | Three creator objects in the supplied order; handles and exact channel URLs remain canonical. |
| `refresh-report.json` | Human readable refresh results and suggested reviews. Suggestions never change reviews or recommendations. |

## Matchup record

`ratings` has independent `overall`, `laning`, and `outOfLane` keys. Values are `null` (unrated), `"na"` (not applicable), or one of `S+ S S- A+ A A- B+ B B- C+ C C- D+ D D-`. Zoe's ranked mirror starts as `"na"`; the author may supply mirror information later.

`status` is `unstarted`, `in-progress`, or `completed`; `needsReview` is a separate boolean. The interface recognizes authored content automatically, while manual completion does not require filling every optional field. `lastReviewedPatch` and `lastModified` start as `null`. Text fields `quickTip` and Markdown `notes` start as empty strings. `roleOverrides` is an optional object keyed by lane role for author-defined future overrides; the canonical champion record remains shared across roles.

Nested recommendations start empty:

```json
{
  "runePages": [],
  "summonerSpellSets": [],
  "startingItemSets": [],
  "builds": [],
  "situationalItems": [],
  "abilityOrder": {
    "levels": [null, null, null, null, null, null],
    "maxOrder": [],
    "alternatives": []
  },
  "presetReferences": {}
}
```

### Rune pages

Each page is `{id,name,primaryRecommendation,primaryTreeId,keystoneId,primaryRuneIds,secondaryTreeId,secondaryRuneIds,shardIds,explanation}`. Store all rune and tree IDs as strings. `primaryRuneIds` has exactly three minor runes in row order; the keystone has its separate field. `secondaryRuneIds` has two minor runes from different rows of a different tree. `shardIds` has three choices in offense/flex/defense order. Slot legality comes from the pinned game catalogs. Incomplete pages may be kept as private drafts; publication validation requires legal complete pages.

### Spell sets and starting items

Summoner spell sets are `{id,name,primary,spellIds:[string,string],explanation}` with two different spell IDs. Numeric Riot spell keys are strings (for example, `"4"` is the stable Flash key); display names come from the catalog.

Starting sets are `{id,name,primary,items:[itemReference],explanation}`. Item references are `{itemId:string,quantity:integer,stage?:string,category?:string}`. Quantity must be from 1 through 99. The optional stage is author supplied text. Situational item categories are editable in the visual editor and appear as groups publicly.

### Builds

Builds are `{id,name,primary,items,components,boots,situationalItems,explanation,conditions}`. Each item field is an ordered array of item references with no imposed item limit. `components` permits intermediate purchases. `boots` remains an array to support alternatives. The record's top-level `situationalItems` uses the same item references.

Removed items remain in `game-assets.json` with `available:false` and `historical:true`; validation permits an existing historical reference. The default new-item catalog offers only accessible Summoner's Rift items, using Data Dragon map and purchase flags plus pinned client item visibility and excluding alternate-mode numeric ID variants.

### Ability order

`levels` always has six positions; each is `Q`, `W`, `E`, `R`, or `null`. Rank limits are checked at each level, and `R` is first available at level 6. `maxOrder` is empty or a permutation of `Q`, `W`, `E`. `alternatives` is an array of `{levels,maxOrder}` objects. No recommendation is prefilled.

## Presets

Each preset is `{id,name,type,description,configuration,lastModified}`. `type` is one of `runePages`, `builds`, `startingItemSets`, `summonerSpellSets`, `abilityOrder`; `configuration` has the corresponding record field's full shape. Array-based fields therefore have an array configuration; ability order has an object configuration.

Applying a preset copies its configuration. `record.presetReferences[field]` optionally stores the preset ID for explicit global update behavior. Champion-only overrides remove that reference and keep the copied configuration. Before an explicit global update, the editor reports the number of referenced matchups and requires overwrite confirmation. A preset reference must resolve to a preset of the same field type.

## CSV

Canonical columns are `championId,championName,overall,laning,outOfLane,quickTip,notes,lastReviewedPatch,status,needsReview`. CSV uses quoted cells, UTF-8 with a BOM, escaped double quotes, and CRLF rows. Quoted multiline notes and Unicode are supported. Rows merge by champion ID, preserving all nested data. Omitted columns preserve existing values; supplied empty cells clear optional text or a rating. `needsReview` accepts true/false or 1/0. Invalid champion IDs, duplicate rows, tiers, statuses or booleans prevent applying the preview.

## Refresh and historical assets

`node scripts/refresh-zoe-data.mjs` discovers the current Data Dragon version and caches relevant icons into `/zoe/assets/<version>/`. Optional `--version <data-dragon-version>` pins an explicit supported release. All required metadata and cached images must download before JSON replacement. Existing malformed JSON aborts refresh with a recovery message. Refresh stores a timestamped snapshot under the ignored `.zoe-local/refresh-backups/` directory and restores already-written files if a later replacement fails.

Refresh adds a blank matchup only when a new stable champion ID appears. It preserves every existing authored matchup, preset, role mapping, review patch, review flag, target guide patch and guide update date. It preserves metadata for removed items. It writes a report identifying changed items/runes and potentially affected saved recommendations; these are suggestions requiring the author to review. The published metadata identifies the current game patch separately from the Data Dragon asset version and guide target patch.

Dates use the author's America/New_York calendar day; modification and refresh timestamps use ISO 8601 UTC. Official patch commentary and manually authored commentary remain separate in the history dataset.
