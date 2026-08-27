# Library

Drop Markdown files in this folder and they appear on the Quiet Reader home
screen automatically — no configuration, no file picker. Titles come from each
document's first `#` heading, and a subfolder becomes the folder label on the
card.

```
library/
  your-guide.md
  guides/naming-conventions.md
```

Open one directly with `?doc=<path without .md>`, for example
`http://localhost:5173/?doc=guides/naming-conventions`.

This README is ignored by the library, as is any file whose name starts with
`_`. The folder ships empty: everything here is yours.
