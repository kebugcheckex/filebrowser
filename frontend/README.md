# Retired Vue UI

This is the original Vue 3 UI of File Browser. It was retired on 2026-11-20,
when the React UI in `../frontend-react/` started being served at the root
path. The code is kept for historical reference only. It is not built,
embedded in the binary, linted, or tested, and its dependencies are not
updated.

The exception is `src/i18n/`: the React UI imports its translation catalogs
from there, and Transifex syncs them there (`../transifex.yml`). Edit only
`src/i18n/en.json`.
