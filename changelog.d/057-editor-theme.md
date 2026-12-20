### Changed

- Editors follow the local Poodle theme in light and dark mode. Remove Nightfire
  overrides that only matched Poodle's dark theme. The Nightfire stylesheet
  import is now optional.
- If your own CSS reads a `--nightfire-*` property, declare it yourself or add a
  fallback. Nightfire now resolves its defaults inside the editor. All 25 public
  overrides still work.
