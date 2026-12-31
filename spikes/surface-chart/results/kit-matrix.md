# What the test kit says each surface admits

THROWAWAY SPIKE output, written by `spikes/surface-chart/kit/run.mjs` from one run of `claude plugin test`.
The kit validates the tree a mod returns under a surface's rules and runs its handlers. **It never paints**: "accepted" means the engine's validation let the tree or the call through, not that a person sees or can click anything.

- Claude Code: 2.1.358 (Claude Code)
- Cells: **2006** (accepted 1375, refused 525, kit cannot show 106)
- Test run: exit 0; 21 pass, 0 fail

Reading a cell: `accepted` = let through as sent; `accepted, changed` = let through, but what the kit holds is not what was sent (the note says how); `accepted, drawn empty` = not refused, yet the kit holds an empty Box where the element was, so nothing of it would show; `refused Rn` = refused, reason n in the list at the end; `cannot show` = the kit has no way to answer; `·` = not asked.

## Differences between surfaces

39 of 503 rows differ between surfaces: 12 are accepted on some and refused on others; the rest are accepted on all four, but what the kit holds for them is not the same everywhere.

| container | probe | terminal | desktop | vscode | mobile |
| -- | -- | -- | -- | -- | -- |
| band | Text bold | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Text>.weight: sent nothing, drawn "semibold" | accepted: DRAWN DIFFERS FROM SENT: root<Text>.weight: sent nothing, drawn "semibold" | accepted: DRAWN DIFFERS FROM SENT: root<Text>.weight: sent nothing, drawn "semibold" |
| statusline | Text bold | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Text>.weight: sent nothing, drawn "semibold" | accepted: DRAWN DIFFERS FROM SENT: root<Text>.weight: sent nothing, drawn "semibold" | accepted: DRAWN DIFFERS FROM SENT: root<Text>.weight: sent nothing, drawn "semibold" |
| band | spinner by `Client`: a surface module turns the frame on its own clock (`surface.every`) (g10) | accepted: the Client's module drew "client ◐ tick=0", then "client ◓ tick=1" after ui.advance(100), then "client ◒ tick=11" after 1000 ms more (a timer every 100 ms): the surface clock turns it with no hook run | accepted: the Client's module drew "client ◐ tick=0", then "client ◓ tick=1" after ui.advance(100), then "client ◒ tick=11" after 1000 ms more (a timer every 100 ms): the surface clock turns it with no hook run | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it: no Client runs here, so nothing turns | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it: no Client runs here, so nothing turns |
| statusline | spinner by `Client`: a surface module turns the frame on its own clock (`surface.every`) (g10) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Client in a StatusLine, which draws only Box, Text and Link: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Client in a StatusLine, which draws only Box, Text and Link: take it out | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it: no Client runs here, so nothing turns | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it: no Client runs here, so nothing turns |
| band | Box gap="sm" | accepted: drawn as sent | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Box>.gap: sent "sm", drawn nothing; root<Box>.columnGap: sent nothing, drawn 1; root<Box>.rowGap: sent nothing, drawn 0 | accepted: drawn as sent |
| statusline | Box gap="sm" | accepted: drawn as sent | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Box>.gap: sent "sm", drawn nothing; root<Box>.columnGap: sent nothing, drawn 1; root<Box>.rowGap: sent nothing, drawn 0 | accepted: drawn as sent |
| band | Text weight="semibold" | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true |
| statusline | Text weight="semibold" | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true |
| band | Text weight="bold" | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true |
| statusline | Text weight="bold" | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true | accepted: DRAWN DIFFERS FROM SENT: root<Text>.bold: sent nothing, drawn true |
| band | Link href="http://…" (f05) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["http"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["http"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["http"] |
| statusline | Link href="http://…" (f05) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["http"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["http"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["http"] |
| band | Link href="file:///…" (a folder or the transcript) (f03) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["folder"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["folder"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["folder"] |
| statusline | Link href="file:///…" (a folder or the transcript) (f03) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["folder"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["folder"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["folder"] |
| band | Link href="claudectl://open/x" (the bar's own handler) (f03) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["open"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["open"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["open"] |
| statusline | Link href="claudectl://open/x" (the bar's own handler) (f03) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["open"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["open"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["open"] |
| band | Link href="vscode://file/…" (f04) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["code"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["code"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["code"] |
| statusline | Link href="vscode://file/…" (f04) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["code"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["code"] | accepted: DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["code"] |
| band | Progress value={0.5} | accepted: DRAWN DIFFERS FROM SENT: root: sent <Progress>, drawn <Box> holding [{"type":"Text","children":["context"," ",{"type":"Text","pr… | accepted: DRAWN DIFFERS FROM SENT: root: sent <Progress>, drawn <Box> holding [{"type":"Text","children":["context"," ",{"type":"Text","pr… | accepted: DRAWN DIFFERS FROM SENT: root: sent <Progress>, drawn <Box> holding [{"type":"Text","children":["context"," ",{"type":"Text","pr… | accepted: drawn as sent |
| band | Progress with no value (a task with no known end: the engine's own spinner) (g10) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Progress>, drawn <Text> holding ["working"," ",{"type":"Text","props":{"dimColor":true},"chi… | accepted: DRAWN DIFFERS FROM SENT: root: sent <Progress>, drawn <Text> holding ["working"," ",{"type":"Text","props":{"dimColor":true},"chi… | accepted: drawn as sent |
| band | Svg (a still picture) | accepted: DRAWN DIFFERS FROM SENT: root: sent <Svg>, drawn <Box> with nothing in it | accepted: drawn as sent | accepted: drawn as sent | accepted: drawn as sent |
| statusline | Svg (a still picture) | accepted: DRAWN DIFFERS FROM SENT: root: sent <Svg>, drawn <Box> with nothing in it | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out |
| band | Svg isInteractive, with a <title> tooltip and a SMIL animation (f01) | accepted: DRAWN DIFFERS FROM SENT: root: sent <Svg>, drawn <Box> with nothing in it | accepted: drawn as sent | accepted: drawn as sent | accepted: drawn as sent |
| statusline | Svg isInteractive, with a <title> tooltip and a SMIL animation (f01) | accepted: DRAWN DIFFERS FROM SENT: root: sent <Svg>, drawn <Box> with nothing in it | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out |
| band | Raster, one cell: █ (g06) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| statusline | Raster, one cell: █ (g06) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Raster in a StatusLine, which draws only Box, Text and Link: take it out | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| band | Raster, one cell: ⠿ (braille) (g07) | accepted: drawn as sent | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| statusline | Raster, one cell: ⠿ (braille) (g07) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Raster in a StatusLine, which draws only Box, Text and Link: take it out | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| band | Raster, one cell: ⚡ (a BMP symbol that may take two cells) (g03) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree AbovePrompt refuses: Raster "r" cell 0 holds U+26A1, which is not one printable width-1 code point (a control, combining or wide character) | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| statusline | Raster, one cell: ⚡ (a BMP symbol that may take two cells) (g03) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Raster in a StatusLine, which draws only Box, Text and Link: take it out | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| band | Raster, one cell: 📒 (an emoji outside the BMP) (g01) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree AbovePrompt refuses: Raster "r" cell 0 holds code point 128210, beyond the Basic Multilingual Plane | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| statusline | Raster, one cell: 📒 (an emoji outside the BMP) (g01) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Raster in a StatusLine, which draws only Box, Text and Link: take it out | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: root: sent <Raster>, drawn <Box> with nothing in it |
| band | the element table: the names `$.ui.resolve(e)` holds, in its order | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Link,Code,Markdown,Progress,Client,Raster,Image,Svg,Shader | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Svg,Link,Code,Markdown,Progress,Client,Shader,Image,Raster | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Svg,Link,Code,Markdown,Progress,Image,Client,Raster,Shader | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Svg,Link,Code,Markdown,Progress,Shader,Image,Client,Raster |
| statusline | the element table: the names `$.ui.resolve(e)` holds, in its order | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Link,Code,Markdown,Progress,Client,Raster,Image,Svg,Shader | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Svg,Link,Code,Markdown,Progress,Client,Shader,Image,Raster | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Svg,Link,Code,Markdown,Progress,Image,Client,Raster,Shader | accepted: $.ui.resolve(e) holds: Box,Text,Button,Input,Select,Svg,Link,Code,Markdown,Progress,Shader,Image,Client,Raster |
| band | Client (a region a surface module of the mod draws) (g10) | accepted: drawn as sent: <Client> {"key":"spin","module":"hooks/spin-client.tsx","props":{"everyMs":100}} | accepted: drawn as sent: <Client> {"key":"spin","module":"hooks/spin-client.tsx","props":{"everyMs":100}} | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it |
| statusline | Client (a region a surface module of the mod draws) (g10) | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Client in a StatusLine, which draws only Box, Text and Link: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Client in a StatusLine, which draws only Box, Text and Link: take it out | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it | accepted: DRAWN DIFFERS FROM SENT: sent <Client>, drawn <Box> with nothing in it |
| band | Shader around an Svg | accepted: DRAWN DIFFERS FROM SENT: sent <Shader>, drawn <Box> with nothing in it | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree AbovePrompt refuses: a Shader outside a Backdrop: take it out | accepted: DRAWN DIFFERS FROM SENT: sent <Shader>, drawn <Box> holding [{"type":"Svg","props":{"source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 8 8\"><rect width=\"8\" height=\"8\"/></svg>","alt":"a square"}}] | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree AbovePrompt refuses: a Shader outside a Backdrop: take it out |
| statusline | Shader around an Svg | accepted: DRAWN DIFFERS FROM SENT: sent <Shader>, drawn <Box> with nothing in it | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: a Shader outside a Backdrop: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out | refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: a Shader outside a Backdrop: take it out |
| band | what the band's hook is handed (`e.surface`, `e.viewport`, `e.props`), with a viewport the test gave | accepted: the hook was handed {"surface":"terminal","component":"AbovePrompt","plugin":"surface-probe","viewport":{"columns":120,"rows":40,"isFullscreen":false},"props":{"hasSurvey":false,"isCollapsed":false,"isWorking":false,"maxRows":10,"bodyColumns":120,"scroll":{"offset":0,"bodyRows":10},"view":{}}} | accepted: the hook was handed {"surface":"desktop","component":"AbovePrompt","plugin":"surface-probe","viewport":{"columns":120,"rows":40},"props":{"hasSurvey":false,"isCollapsed":false,"isWorking":false,"maxRows":10,"bodyColumns":120,"scroll":{"offset":0,"bodyRows":10},"view":{}}} | accepted: the hook was handed {"surface":"vscode","component":"AbovePrompt","plugin":"surface-probe","viewport":{"columns":120,"rows":40},"props":{"hasSurvey":false,"isCollapsed":false,"isWorking":false,"maxRows":10,"bodyColumns":120,"scroll":{"offset":0,"bodyRows":10},"view":{}}} | accepted: the hook was handed {"surface":"mobile","component":"AbovePrompt","plugin":"surface-probe","viewport":{"columns":120,"rows":40},"props":{"hasSurvey":false,"isCollapsed":false,"isWorking":false,"maxRows":10,"bodyColumns":120,"scroll":{"offset":0,"bodyRows":10},"view":{}}} |

## Container: the band above the prompt (`AbovePrompt`)

The types: "Raised on every attached surface." One tree per plugin, drawn by a `ui.render` hook; Buttons in it can be pressed.

### 1. Glyph families

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| g01 as plain Text: single-code-point emoji (🥉 🥈 🥇 🏆 📒 📜 🔗 🚦 📁 🤖 🎨 💭 🔋 🔥 🥚 🐉 😴 🙂 🤔 🧐 🤯 🆕) | g01 | accepted | accepted | accepted | accepted | drawn as sent; 22/22 samples read back identical as Text, code unit for code unit |
| g01 as the label of a plain Button: single-code-point emoji | g01 | accepted | accepted | accepted | accepted | drawn as sent; 22/22 samples read back identical as Button label, code unit for code unit; 22/22 samples read back identical as Button text, code unit for code unit |
| g01 in a Text with a colour (cyan): single-code-point emoji | g01 | accepted | accepted | accepted | accepted | drawn as sent; 22/22 samples read back identical as coloured Text, code unit for code unit |
| g02 as plain Text: emoji that need a variation selector (U+FE0F) (🎖️ 🌡️ 🌤️ ❤️ ✈️ ☀️ 🌶️ ⛈️ 🌪️ 🗑️) | g02 | accepted | accepted | accepted | accepted | drawn as sent; 10/10 samples read back identical as Text, code unit for code unit |
| g02 as the label of a plain Button: emoji that need a variation selector (U+FE0F) | g02 | accepted | accepted | accepted | accepted | drawn as sent; 10/10 samples read back identical as Button label, code unit for code unit; 10/10 samples read back identical as Button text, code unit for code unit |
| g02 in a Text with a colour (cyan): emoji that need a variation selector (U+FE0F) | g02 | accepted | accepted | accepted | accepted | drawn as sent; 10/10 samples read back identical as coloured Text, code unit for code unit |
| g03 as plain Text: symbols with a text default (may be 1 or 2 cells) (⏱ ⚡ ⚠ ☕ ⛅ ⭐ ✨ ⌨) | g03 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as Text, code unit for code unit |
| g03 as the label of a plain Button: symbols with a text default (may be 1 or 2 cells) | g03 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as Button label, code unit for code unit; 8/8 samples read back identical as Button text, code unit for code unit |
| g03 in a Text with a colour (cyan): symbols with a text default (may be 1 or 2 cells) | g03 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as coloured Text, code unit for code unit |
| g04 as plain Text: joined emoji (ZWJ sequences) (❤️‍🔥 🧑‍🦱 🏳️‍🌈) | g04 | accepted | accepted | accepted | accepted | drawn as sent; 3/3 samples read back identical as Text, code unit for code unit |
| g04 as the label of a plain Button: joined emoji (ZWJ sequences) | g04 | accepted | accepted | accepted | accepted | drawn as sent; 3/3 samples read back identical as Button label, code unit for code unit; 3/3 samples read back identical as Button text, code unit for code unit |
| g04 in a Text with a colour (cyan): joined emoji (ZWJ sequences) | g04 | accepted | accepted | accepted | accepted | drawn as sent; 3/3 samples read back identical as coloured Text, code unit for code unit |
| g05 as plain Text: circle scale (text glyphs) (○ ◐ ● ◉ ★ ·) | g05 | accepted | accepted | accepted | accepted | drawn as sent; 6/6 samples read back identical as Text, code unit for code unit |
| g05 as the label of a plain Button: circle scale (text glyphs) | g05 | accepted | accepted | accepted | accepted | drawn as sent; 6/6 samples read back identical as Button label, code unit for code unit; 6/6 samples read back identical as Button text, code unit for code unit |
| g05 in a Text with a colour (cyan): circle scale (text glyphs) | g05 | accepted | accepted | accepted | accepted | drawn as sent; 6/6 samples read back identical as coloured Text, code unit for code unit |
| g06 as plain Text: bar and block heights (▁ ▂ ▃ ▄ ▅ ▆ ▇ █) | g06 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as Text, code unit for code unit |
| g06 as the label of a plain Button: bar and block heights | g06 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as Button label, code unit for code unit; 8/8 samples read back identical as Button text, code unit for code unit |
| g06 in a Text with a colour (cyan): bar and block heights | g06 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as coloured Text, code unit for code unit |
| g07 as plain Text: braille fill (⠁ ⠃ ⠇ ⠧ ⠿) | g07 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as Text, code unit for code unit |
| g07 as the label of a plain Button: braille fill | g07 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as Button label, code unit for code unit; 5/5 samples read back identical as Button text, code unit for code unit |
| g07 in a Text with a colour (cyan): braille fill | g07 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as coloured Text, code unit for code unit |
| g08 as plain Text: shade blocks (░ ▒ ▓ █ ⬛) | g08 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as Text, code unit for code unit |
| g08 as the label of a plain Button: shade blocks | g08 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as Button label, code unit for code unit; 5/5 samples read back identical as Button text, code unit for code unit |
| g08 in a Text with a colour (cyan): shade blocks | g08 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as coloured Text, code unit for code unit |
| g09 as plain Text: separators, arrows and signs (│ ⑂ ↑ ↓ → ✚ Σ … [📒]) | g09 | accepted | accepted | accepted | accepted | drawn as sent; 9/9 samples read back identical as Text, code unit for code unit |
| g09 as the label of a plain Button: separators, arrows and signs | g09 | accepted | accepted | accepted | accepted | drawn as sent; 9/9 samples read back identical as Button label, code unit for code unit; 9/9 samples read back identical as Button text, code unit for code unit |
| g09 in a Text with a colour (cyan): separators, arrows and signs | g09 | accepted | accepted | accepted | accepted | drawn as sent; 9/9 samples read back identical as coloured Text, code unit for code unit |
| g10 as plain Text: spinner: placeholder frames changing over time (◐ ◓ ◑ ◒) | g10 | accepted | accepted | accepted | accepted | drawn as sent; 4/4 samples read back identical as Text, code unit for code unit |
| g10 as the label of a plain Button: spinner: placeholder frames changing over time | g10 | accepted | accepted | accepted | accepted | drawn as sent; 4/4 samples read back identical as Button label, code unit for code unit; 4/4 samples read back identical as Button text, code unit for code unit |
| g10 in a Text with a colour (cyan): spinner: placeholder frames changing over time | g10 | accepted | accepted | accepted | accepted | drawn as sent; 4/4 samples read back identical as coloured Text, code unit for code unit |

### 2. Colours and text styles

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| Text color="red" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="green" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="yellow" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="magenta" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="cyan" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text dimColor | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="#d7af5f" (hex) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="warning" (a theme key) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="userMessageBackground" (a theme key outside the listed ones) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="256:143" (the bar's 256-colour spelling) | g11 | **refused** R2 | **refused** R2 | **refused** R2 | **refused** R2 |  |
| Text color="256:208" | g11 | **refused** R2 | **refused** R2 | **refused** R2 | **refused** R2 |  |
| Text color="ansi256(143)" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="rgb(215,175,95)" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="#da5" (three-digit hex) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="#d7af5f80" (hex with alpha) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="143" (digits alone) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="ansi:yellow" |  | **refused** R2 | **refused** R2 | **refused** R2 | **refused** R2 |  |
| Text color="yellowBright" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="not-a-colour" (a string no surface knows) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text backgroundColor="256:143" | g11 | **refused** R4 | **refused** R4 | **refused** R4 | **refused** R4 |  |
| Text color="" (an empty string) |  | **refused** R2 | **refused** R2 | **refused** R2 | **refused** R2 |  |
| Text color={143} (a number, not a string) |  | **refused** R2 | **refused** R2 | **refused** R2 | **refused** R2 |  |
| Text whose words hold an SGR escape (ESC[31m…ESC[0m) | g11 | **refused** R6 | **refused** R6 | **refused** R6 | **refused** R6 |  |
| Text whose words hold an OSC 8 link escape | g12 | **refused** R6 | **refused** R6 | **refused** R6 | **refused** R6 |  |
| Text whose words hold a line break |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text whose words hold a tab |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text backgroundColor="blue" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text backgroundColor="#303030" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text inverse |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text underline | g12 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="cyan" underline (the bar's link look) | g12 | accepted | accepted | accepted | accepted | drawn as sent |
| Text bold |  | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Text italic |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text strikethrough |  | accepted | accepted | accepted | accepted | drawn as sent |
| a coloured Text inside a Text (one line, several colours) | g11 | accepted | accepted | accepted | accepted | drawn as sent |

### 3. Spinners

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| spinner by timer: `$.clock.every` + `$.ui.invalidate("ui.render")`, the hook draws the frame the clock is at | g10 | accepted | accepted | accepted | accepted | the drawing followed each invalidate; timer every 100 ms: the frame changed after 100 ms; in one mocked second the timer fired 10 times and the hook drew 10 times; timer every 10 ms: the frame changed after 100 ms; in one mocked second the timer fired 100 times and the hook drew 100 times; timer eve… |
| redraw rate limit: are invalidates that come faster than the documented rate folded? | g10 | cannot show | cannot show | cannot show | cannot show | the kit drew once for every invalidate, even 1000 in one mocked second (timer every 1 ms: the frame changed after 100 ms; in one mocked second the timer fired 1000 times and the hook drew 1000 times): it folds nothing, so the documented limit ("ten a second at most, thirty in the terminal for a show… |
| spinner by `Client`: a surface module turns the frame on its own clock (`surface.every`) | g10 | accepted | accepted | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |

### 4. Elements and their props

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| Box, empty |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box flexDirection="row" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box flexDirection="column" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box mono (a fixed-width face off the terminal) | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Box flexWrap="wrap" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box gap={1} |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box gap="sm" |  | accepted | accepted | accepted, changed | accepted | differs: see "Differences between surfaces" |
| Box borderStyle="round" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box backgroundColor="#303030" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box width={20} height={1} | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Box paddingX={1} |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box justifyContent="space-between" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box overflow="hidden" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Box title="…" (no such prop: a native tooltip?) | f01 | **refused** R9 | **refused** R9 | **refused** R9 | **refused** R9 |  |
| a bare string as the whole answer |  | **refused** R11 | **refused** R11 | **refused** R11 | **refused** R11 |  |
| Text wrap="wrap" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate-end" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate-middle" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate-start" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="end" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="middle" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="clip" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="ellipsis" (not one of the spellings) | g14 | **refused** R12 | **refused** R12 | **refused** R12 | **refused** R12 |  |
| Text maxLines={1} | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="caption" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="footnote" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="body" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="heading" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="title" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text weight="regular" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text weight="medium" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text weight="semibold" |  | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Text weight="bold" |  | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Text mono | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Text tabular (digits of one width) | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Text title="…" (no such prop: a native tooltip?) | f01 | **refused** R14 | **refused** R14 | **refused** R14 | **refused** R14 |  |
| Button (label, with chrome) | f12 | accepted | accepted | accepted | accepted | drawn as sent |
| Button plain | f12 | accepted | accepted | accepted | accepted | drawn as sent |
| Button variant="primary" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Button variant="secondary" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Button hotkey="1" | f11 | accepted | accepted | accepted | accepted | drawn as sent |
| Button hotkey="m" | f11 | accepted | accepted | accepted | accepted | drawn as sent |
| Button hotkey="M" (uppercase) | f11 | **refused** R16 | **refused** R16 | **refused** R16 | **refused** R16 |  |
| Button hotkey="ctrl+m" (a chord) | f11 | **refused** R16 | **refused** R16 | **refused** R16 | **refused** R16 |  |
| Button action="app:cycleDiffBase" (an engine keybinding action) | f11 | accepted | accepted | accepted | accepted | drawn as sent |
| Button action="surface-probe:nothing" (an unknown action) | f11 | **refused** R17 | **refused** R17 | **refused** R17 | **refused** R17 |  |
| Button role="dismiss" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Button autoFocus | f11 | accepted | accepted | accepted | accepted | drawn as sent |
| Button dimColor |  | accepted | accepted | accepted | accepted | drawn as sent |
| Button with one Text child (a coloured mark) |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.label: sent nothing, drawn "opus" |
| Button with two Text children |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.label: sent nothing, drawn "🥇opus" |
| Button with a string and a Text child |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.label: sent nothing, drawn "opus 2m" |
| Button with one string child and no key |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.key: sent nothing, drawn "Go"; root<Button>.label: sent nothing, drawn "Go"; root<Button>: sent 1 children, drawn 0 |
| Button with a Text child and neither key nor label |  | **refused** R18 | **refused** R18 | **refused** R18 | **refused** R18 |  |
| Button holding a Box (a card) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Button inside a Button |  | **refused** R19 | **refused** R19 | **refused** R19 | **refused** R19 |  |
| two Buttons under one key |  | accepted | accepted | accepted | accepted | drawn as sent |
| Button color="red" (no such prop) |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.color: sent "red", drawn nothing |
| Button tooltip="…" (no such prop) | f01 | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.tooltip: sent "a tooltip", drawn nothing |
| Button title="…" (no such prop) | f01 | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.title: sent "a tooltip", drawn nothing |
| Button disabled (no such prop) |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root<Button>.disabled: sent true, drawn nothing |
| Link href="https://…" | f05 | accepted | accepted | accepted | accepted | drawn as sent |
| Link href="https://…" label="PR" | f05 | accepted | accepted | accepted | accepted | drawn as sent |
| Link href="https://…" holding a coloured Text | g12 | accepted | accepted | accepted | accepted | drawn as sent |
| Link href="http://…" | f05 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="file:///…" (a folder or the transcript) | f03 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="claudectl://open/x" (the bar's own handler) | f03 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="vscode://file/…" | f04 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="" (blank) |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["nowhere"] |
| Link with a 2,048-character address |  | accepted | accepted | accepted | accepted | drawn as sent |
| Link with a 3,000-character address |  | **refused** R20 | **refused** R20 | **refused** R20 | **refused** R20 |  |
| Progress value={0.5} |  | accepted, changed | accepted, changed | accepted, changed | accepted | differs: see "Differences between surfaces" |
| Progress with no value (a task with no known end: the engine's own spinner) | g10 | accepted | accepted, changed | accepted, changed | accepted | differs: see "Differences between surfaces" |
| Input |  | accepted | accepted | accepted | accepted | drawn as sent |
| Select (a model or effort picker) | f08 | accepted | accepted | accepted | accepted | drawn as sent |
| Code |  | accepted | accepted | accepted | accepted | drawn as sent |
| Markdown |  | accepted | accepted | accepted | accepted | drawn as sent |
| Markdown with a link and onLinkPress | f05 | accepted | accepted | accepted | accepted | drawn as sent |
| Image (one RGBA pixel) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Svg (a still picture) |  | accepted, **drawn empty** | accepted | accepted | accepted | differs: see "Differences between surfaces" |
| Svg isInteractive, with a <title> tooltip and a SMIL animation | f01 | accepted, **drawn empty** | accepted | accepted | accepted | differs: see "Differences between surfaces" |
| Raster, one cell: █ | g06 | accepted | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Raster, one cell: ⠿ (braille) | g07 | accepted | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Raster, one cell: ⚡ (a BMP symbol that may take two cells) | g03 | **refused** R30 | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Raster, one cell: 📒 (an emoji outside the BMP) | g01 | **refused** R31 | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Tooltip (is there such an element?) | f01 | **refused** R32 | **refused** R32 | **refused** R32 | **refused** R32 |  |
| Spinner (is there such an element?) | g10 | **refused** R33 | **refused** R33 | **refused** R33 | **refused** R33 |  |
| Icon (is there such an element?) |  | **refused** R34 | **refused** R34 | **refused** R34 | **refused** R34 |  |
| the element table: the names `$.ui.resolve(e)` holds, in its order |  | accepted | accepted | accepted | accepted | differs: see "Differences between surfaces" |
| Client (a region a surface module of the mod draws) | g10 | accepted | accepted | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Shader around an Svg |  | accepted, **drawn empty** | **refused** R35 | accepted, changed | **refused** R35 | differs: see "Differences between surfaces" |

### 5. Tooltip substitutes (hover)

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| tooltip substitute: keyed Box, absolute child drawn display="none" with hover display="flex" | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| the same card with a border and a background | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| the same card under a Box with no key (and no scope) | f01 | **refused** R37 | **refused** R37 | **refused** R37 | **refused** R37 |  |
| the card revealed by a hover scope instead of a keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| a hidden Box in the flow revealed on hover (it would move its siblings) | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| the card over a plain Button (a mark that is pressed and explained) | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Box position="absolute" with no hover | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Box display="none" with no hover | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Box hover={{ backgroundColor }} on a keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Text hover={{ color, underline }} inside a keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Text hover outside any keyed Box, no scope | f01 | **refused** R39 | **refused** R39 | **refused** R39 | **refused** R39 |  |
| Text hover naming a scope, outside any keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Button hover inside a keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Button hover outside any keyed Box, no scope | f01 | **refused** R41 | **refused** R41 | **refused** R41 | **refused** R41 |  |
| a hover display="flex" Box inside a Button | f01 | **refused** R37 | **refused** R37 | **refused** R37 | **refused** R37 |  |

### 6. Presses, and the calls a press makes

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| press a plain Button | f12 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; it answered null; the kit's press settled on {"element":"go"} |
| press a Button with chrome | f12 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; it answered null; the kit's press settled on {"element":"go"} |
| press a Button with a Text child | f12 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; it answered null; the kit's press settled on {"element":"go"} |
| press a Button that has a hotkey (the kit presses by key name, not by the hotkey) | f11 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; it answered null; the kit's press settled on {"element":"go"} |
| press a plain Button whose only address is its one-glyph label (📒) | f12 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="📒"; it answered null; the kit's press settled on {"element":"📒"} |
| press a Button role="dismiss" |  | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; it answered null; the kit's press settled on {"element":"go"} |
| press a Button under a hover card (keyed Box) | f01 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; it answered null; the kit's press settled on {"element":"go"} |
| press a Link element (the kit has an act for Buttons and Markdown links only) | f05 | cannot show | cannot show | cannot show | cannot show | the tree stands, but the kit's press rejected: HooksError: press: no Button of surface-probe keyed "PR" is drawn in this AbovePrompt on the terminal surface |
| press a link a Markdown drew (onLinkPress) | f05 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="md"; it answered {"href":"https://example.com/pr/1"}; the kit's press settled on {"element":"md"} |
| type into an Input and press Enter (onSubmit) |  | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="q"; it answered {"value":"sonnet"}; the kit's input settled on {"element":"q","value":"sonnet"} |
| pick an option of a Select (onSelect): a model picker | f08 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="model"; it answered {"value":"sonnet"}; the kit's select settled on {"element":"model","value":"sonnet"} |
| from onPress: `$.ui.copy({ text, surface: press.surface })` (copy the session id) | f02 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's ui.copy hook as {"text":"0a1b2c3d-session-id","surface":"terminal"}, and the mod got back {"isCopied":true}; the kit's press settled on {"element":"go"} |
| from onPress: `$.ui.copy({ text })` with no surface named | f02 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's ui.copy hook as {"text":"0a1b2c3d-session-id"}, and the mod got back {"isCopied":true}; the kit's press settled on {"element":"go"} |
| from onPress: `$.ui.toast(text)` |  | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's ui.toast hook as {"text":"probe toast"}, and the mod got back null; the kit's press settled on {"element":"go"} |
| from onPress: `$.ui.toast(text, { place: "bar", key })` |  | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's ui.toast hook as {"text":"probe toast","place":"bar","key":"probe"}, and the mod got back null; the kit's press settled on {"element":"go"} |
| from onPress: `$.ui.status("x")` |  | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's ui.status hook as {"text":"x"}, and the mod got back null; the kit's press settled on {"element":"go"} |
| from onPress: `$.command.run({ command: "model", args: "sonnet" })` | f08 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's command.run hook as {"command":"model","args":"sonnet","origin":{"kind":"plugin","name":"surface-probe"},"presentation":{"isFullscreen":false,"columns":80}}, and the mod got back {}; the kit'… |
| from onPress: `$.tool.call({ tool: "SwitchModel", model })` | f08 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's tool.call hook as {"tool":"SwitchModel","model":"sonnet","tool_use_id":"(minted)"}, and the mod got back {"result":{"isSwitched":true,"message":"ok"}}; the kit's press settled on {"element":"… |
| from onPress: `$.command.run({ command: "effort", args: "high" })` | f09 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's command.run hook as {"command":"effort","args":"high","origin":{"kind":"plugin","name":"surface-probe"},"presentation":{"isFullscreen":false,"columns":80}}, and the mod got back {}; the kit's… |
| from onPress: `$.session.compact()` | f10 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's session.compact hook as {}, and the mod got back {"messages":[{"role":"user","text":"summary","toolUses":[]}],"tokensBefore":84600,"tokensAfter":12000}; the kit's press settled on {"element":… |
| from onPress: `$.process.run([opener, folder])` (open a folder) | f03 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's process.run hook as {"argv":["xdg-open","/home/dev/project"]}, and the mod got back {"exitCode":0,"stdout":"","stderr":"","isStdoutTruncated":false,"isStderrTruncated":false}; the kit's press… |
| from onPress: `$.process.run(["code", folder])` (open in VS Code) | f04 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's process.run hook as {"argv":["code","/home/dev/project"]}, and the mod got back {"exitCode":0,"stdout":"","stderr":"","isStdoutTruncated":false,"isStderrTruncated":false}; the kit's press set… |
| from onPress: `$.process.run([terminal, "-e", "claude"])` (start a new session) | f06 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's process.run hook as {"argv":["x-terminal-emulator","-e","claude"]}, and the mod got back {"exitCode":0,"stdout":"","stderr":"","isStdoutTruncated":false,"isStderrTruncated":false}; the kit's … |
| from onPress: `$.process.run([opener, transcript])` (show the transcript or logs) | f07 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's process.run hook as {"argv":["xdg-open","/home/dev/.claude/projects/p/t.jsonl"]}, and the mod got back {"exitCode":0,"stdout":"","stderr":"","isStdoutTruncated":false,"isStderrTruncated":fals… |
| from onPress: `$.ui.focus({ requestId, key })` onto another Button of the site | f11 | accepted | accepted | accepted | accepted | the handler ran with surface="terminal", component="AbovePrompt", element="go"; its call reached this test's ui.focus hook as {"component":"Pane","requestId":"probe-site","plugin":"surface-probe","element":"target","origin":{"kind":"plugin","name":"surface-probe"}}, and the mod got back {}; the kit'… |
| all four surfaces mounted at once: a press on this one carries its own surface |  | accepted | accepted | accepted | accepted | with bands mounted on terminal, desktop, vscode, mobile together, the press on this one reached the handler with surface="terminal" and requestId="together-terminal" |

### 7. Limits

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| rows beyond maxRows: a column of 25 Text rows (the band is given maxRows 10, the status line 5) |  | accepted | accepted | accepted | accepted | drawn as sent; 25 of 25 rows are in the drawing the kit holds |
| 500 plain Buttons in one row |  | accepted | accepted | accepted | accepted | drawn as sent; 500 of 500 Buttons are in the drawing the kit holds |
| 500 Links in one row |  | accepted | accepted | accepted | accepted | drawn as sent; 500 of 500 Links are in the drawing the kit holds |
| 36 Buttons each with a hotkey of its own (0-9, a-z) | f11 | accepted | accepted | accepted | accepted | drawn as sent; 36 of 36 Buttons are in the drawing the kit holds |
| two Buttons on one hotkey | f11 | accepted | accepted | accepted | accepted | drawn as sent |
| one Text of 5,000 characters | g14 | accepted | accepted | accepted | accepted | drawn as sent; all 1 Text(s) read back whole, 5000 code units each |
| one Text of 100,000 characters |  | accepted | accepted | accepted | accepted | drawn as sent; all 1 Text(s) read back whole, 100000 code units each |
| one Text of 100,001 characters |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root/0: sent a text of 100001 code units, drawn one of 100032; they agree for the first 100000, then the drawn one reads "\n… 31 more characters, not drawn"; 0 Text(s) read back whole (100001 code units each); 1 did not: lengths [100032], the first ending "xxxxxxxxxxxxxxxx\n… |
| 30 Texts of 5,000 characters each (150,000 in the tree) |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root/20/0: sent a text of 5000 code units, drawn one of 32; they agree for the first 0, then the drawn one reads "\n… 34 more characters, not drawn"; root/21/0: sent a text of 5000 code units, drawn one of 0; they agree for the first 0, then the drawn one reads ""; root/22/0… |
| a Button with a 5,000-character label |  | accepted | accepted | accepted | accepted | drawn as sent |
| nesting 40 deep: 40 Boxes around one Text |  | **refused** R42 | **refused** R42 | **refused** R42 | **refused** R42 |  |
| the deepest nesting that stands (Boxes around one Text, tried from 1 up to 45) |  | accepted | accepted | accepted | accepted | 31 Boxes around one Text stand; 32 Boxes were refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree AbovePrompt refuses: deeper than 32 |
| one Box of 20,001 Texts |  | **refused** R44 | **refused** R44 | **refused** R44 | **refused** R44 |  |
| the most Texts one Box holds (9,998 to 10,001 tried; the types: "20,000 nodes") |  | accepted | accepted | accepted | accepted | 9998 Texts stand; 9999 Texts stand; 10000 Texts were refused (returned a tree AbovePrompt refuses: more than 20000 nodes); 10001 Texts were refused (returned a tree AbovePrompt refuses: more than 20000 nodes). Each Text here holds one string, which the count seems to take as a node too |

### 9. `$.ui.status` and `$.ui.toast` from a hook

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| `$.ui.status` called while the site's `ui.render` hook draws |  | accepted | accepted | accepted | accepted | the hook drew its tree and its $.ui.status call reached this test's ui.status hook 1 time(s) with {"text":"pinned while drawing"} |

### 10. What the kit cannot be asked

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| what the band's hook is handed (`e.surface`, `e.viewport`, `e.props`), with a viewport the test gave |  | accepted | accepted | accepted | accepted | differs: see "Differences between surfaces" |
| answer a column Box holding `await next(e)` and a Text of the mod's (keep what is beneath) |  | accepted | accepted | accepted | accepted | the kit holds {"type":"Box","props":{"flexDirection":"column"},"children":[{"type":"engine","ref":1},{"type":"Text","children":["a row of the mod"]}],"part":{"plugin":"surface-probe"}}; keepsBeneath() says true |
| terminal fullscreen against the main screen (classic): every tree probe of 1, 2, 4 and 5 drawn under `viewport.isFullscreen` true and false |  | cannot show | · | · | · | 169 tree probes gave the same answer under both: the kit hands the hook the viewport it is given and validates the same either way, so what differs between the two terminal modes (mouse clicks, hover, where the band sits) is not the kit's to show |
| is this site raised at all on this surface in a real session? |  | cannot show | cannot show | cannot show | cannot show | the kit mounts whatever site a test names on whatever surface it names; it models no session, so it cannot say which sites a surface asks for (the types: AbovePrompt "Raised on every attached surface", StatusLine "Raised on the terminal surface only") |
| paint: how many cells each glyph takes, and whether the row keeps its columns | g13 | cannot show | cannot show | cannot show | cannot show | the kit never paints: it holds the tree as data and measures nothing (a Raster is the one place the engine itself refuses a glyph by width) |
| paint: whether a glyph shows as the picture meant (emoji or text presentation, a joined emoji as one picture, the font) | g02 | cannot show | cannot show | cannot show | cannot show | the kit never paints; the strings arrive whole, and what a terminal font or an app's web view then shows is theirs |
| paint: text cut with … where the cell is too narrow, rows past maxRows scrolled or cut | g14 | cannot show | cannot show | cannot show | cannot show | the kit takes `wrap` and `maxLines` as props and lays nothing out, so no cut is ever made |
| paint: what a surface draws for a colour string it was sent | g11 | cannot show | cannot show | cannot show | cannot show | the kit checks the string's spelling only; "What a surface draws for one it does not know is its own" |
| what a click on a Link opens (a browser, a folder, a custom scheme's handler) | f05 | cannot show | cannot show | cannot show | cannot show | opening a Link is the surface's act, not the mod's: no event reaches the mod and the kit has no act that clicks one |
| pointer: does resting on the glyph show the hover card or restyle the text? | f01 | cannot show | cannot show | cannot show | cannot show | hover runs on the surface with no hook; the kit's `pointer` act reaches a Client's region only |
| input: does the keyboard reach the Button (focus chord, Tab, Enter, its hotkey)? | f11 | cannot show | cannot show | cannot show | cannot show | the kit's `press` names a Button by key and stands for "the person activating it"; its `key` act reaches a Client only, so no chord, focus ring or hotkey is exercised |
| input: does a mouse click reach the Button? | f12 | cannot show | cannot show | cannot show | cannot show | the same `press` stands for a click; whether a surface reports clicks at all (the types name the fullscreen terminal) is outside the kit |
| which elements this surface's app really draws (a mobile app is sent an Input, Select or Progress only if it said it draws one) |  | cannot show | cannot show | cannot show | cannot show | "A hook cannot tell which the app got", and neither can the kit: it validates against the table and stops |

## Container: the status line site (`StatusLine`)

The types: "Raised on the terminal surface only." The kit mounts it on whatever surface a test names and validates it the same way, so the desktop, vscode and mobile columns below say what the validation does, **not** that the site exists there. It draws only Box, Text and Link.

### 1. Glyph families

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| g01 as plain Text: single-code-point emoji (🥉 🥈 🥇 🏆 📒 📜 🔗 🚦 📁 🤖 🎨 💭 🔋 🔥 🥚 🐉 😴 🙂 🤔 🧐 🤯 🆕) | g01 | accepted | accepted | accepted | accepted | drawn as sent; 22/22 samples read back identical as Text, code unit for code unit |
| g01 as the label of a plain Button: single-code-point emoji | g01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g01 in a Text with a colour (cyan): single-code-point emoji | g01 | accepted | accepted | accepted | accepted | drawn as sent; 22/22 samples read back identical as coloured Text, code unit for code unit |
| g02 as plain Text: emoji that need a variation selector (U+FE0F) (🎖️ 🌡️ 🌤️ ❤️ ✈️ ☀️ 🌶️ ⛈️ 🌪️ 🗑️) | g02 | accepted | accepted | accepted | accepted | drawn as sent; 10/10 samples read back identical as Text, code unit for code unit |
| g02 as the label of a plain Button: emoji that need a variation selector (U+FE0F) | g02 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g02 in a Text with a colour (cyan): emoji that need a variation selector (U+FE0F) | g02 | accepted | accepted | accepted | accepted | drawn as sent; 10/10 samples read back identical as coloured Text, code unit for code unit |
| g03 as plain Text: symbols with a text default (may be 1 or 2 cells) (⏱ ⚡ ⚠ ☕ ⛅ ⭐ ✨ ⌨) | g03 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as Text, code unit for code unit |
| g03 as the label of a plain Button: symbols with a text default (may be 1 or 2 cells) | g03 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g03 in a Text with a colour (cyan): symbols with a text default (may be 1 or 2 cells) | g03 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as coloured Text, code unit for code unit |
| g04 as plain Text: joined emoji (ZWJ sequences) (❤️‍🔥 🧑‍🦱 🏳️‍🌈) | g04 | accepted | accepted | accepted | accepted | drawn as sent; 3/3 samples read back identical as Text, code unit for code unit |
| g04 as the label of a plain Button: joined emoji (ZWJ sequences) | g04 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g04 in a Text with a colour (cyan): joined emoji (ZWJ sequences) | g04 | accepted | accepted | accepted | accepted | drawn as sent; 3/3 samples read back identical as coloured Text, code unit for code unit |
| g05 as plain Text: circle scale (text glyphs) (○ ◐ ● ◉ ★ ·) | g05 | accepted | accepted | accepted | accepted | drawn as sent; 6/6 samples read back identical as Text, code unit for code unit |
| g05 as the label of a plain Button: circle scale (text glyphs) | g05 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g05 in a Text with a colour (cyan): circle scale (text glyphs) | g05 | accepted | accepted | accepted | accepted | drawn as sent; 6/6 samples read back identical as coloured Text, code unit for code unit |
| g06 as plain Text: bar and block heights (▁ ▂ ▃ ▄ ▅ ▆ ▇ █) | g06 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as Text, code unit for code unit |
| g06 as the label of a plain Button: bar and block heights | g06 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g06 in a Text with a colour (cyan): bar and block heights | g06 | accepted | accepted | accepted | accepted | drawn as sent; 8/8 samples read back identical as coloured Text, code unit for code unit |
| g07 as plain Text: braille fill (⠁ ⠃ ⠇ ⠧ ⠿) | g07 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as Text, code unit for code unit |
| g07 as the label of a plain Button: braille fill | g07 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g07 in a Text with a colour (cyan): braille fill | g07 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as coloured Text, code unit for code unit |
| g08 as plain Text: shade blocks (░ ▒ ▓ █ ⬛) | g08 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as Text, code unit for code unit |
| g08 as the label of a plain Button: shade blocks | g08 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g08 in a Text with a colour (cyan): shade blocks | g08 | accepted | accepted | accepted | accepted | drawn as sent; 5/5 samples read back identical as coloured Text, code unit for code unit |
| g09 as plain Text: separators, arrows and signs (│ ⑂ ↑ ↓ → ✚ Σ … [📒]) | g09 | accepted | accepted | accepted | accepted | drawn as sent; 9/9 samples read back identical as Text, code unit for code unit |
| g09 as the label of a plain Button: separators, arrows and signs | g09 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g09 in a Text with a colour (cyan): separators, arrows and signs | g09 | accepted | accepted | accepted | accepted | drawn as sent; 9/9 samples read back identical as coloured Text, code unit for code unit |
| g10 as plain Text: spinner: placeholder frames changing over time (◐ ◓ ◑ ◒) | g10 | accepted | accepted | accepted | accepted | drawn as sent; 4/4 samples read back identical as Text, code unit for code unit |
| g10 as the label of a plain Button: spinner: placeholder frames changing over time | g10 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| g10 in a Text with a colour (cyan): spinner: placeholder frames changing over time | g10 | accepted | accepted | accepted | accepted | drawn as sent; 4/4 samples read back identical as coloured Text, code unit for code unit |

### 2. Colours and text styles

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| Text color="red" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="green" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="yellow" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="magenta" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="cyan" | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text dimColor | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="#d7af5f" (hex) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="warning" (a theme key) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="userMessageBackground" (a theme key outside the listed ones) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="256:143" (the bar's 256-colour spelling) | g11 | **refused** R3 | **refused** R3 | **refused** R3 | **refused** R3 |  |
| Text color="256:208" | g11 | **refused** R3 | **refused** R3 | **refused** R3 | **refused** R3 |  |
| Text color="ansi256(143)" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="rgb(215,175,95)" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="#da5" (three-digit hex) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="#d7af5f80" (hex with alpha) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="143" (digits alone) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="ansi:yellow" |  | **refused** R3 | **refused** R3 | **refused** R3 | **refused** R3 |  |
| Text color="yellowBright" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="not-a-colour" (a string no surface knows) |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text backgroundColor="256:143" | g11 | **refused** R5 | **refused** R5 | **refused** R5 | **refused** R5 |  |
| Text color="" (an empty string) |  | **refused** R3 | **refused** R3 | **refused** R3 | **refused** R3 |  |
| Text color={143} (a number, not a string) |  | **refused** R3 | **refused** R3 | **refused** R3 | **refused** R3 |  |
| Text whose words hold an SGR escape (ESC[31m…ESC[0m) | g11 | **refused** R7 | **refused** R7 | **refused** R7 | **refused** R7 |  |
| Text whose words hold an OSC 8 link escape | g12 | **refused** R7 | **refused** R7 | **refused** R7 | **refused** R7 |  |
| Text whose words hold a line break |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text whose words hold a tab |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text backgroundColor="blue" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text backgroundColor="#303030" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text inverse |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text underline | g12 | accepted | accepted | accepted | accepted | drawn as sent |
| Text color="cyan" underline (the bar's link look) | g12 | accepted | accepted | accepted | accepted | drawn as sent |
| Text bold |  | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Text italic |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text strikethrough |  | accepted | accepted | accepted | accepted | drawn as sent |
| a coloured Text inside a Text (one line, several colours) | g11 | accepted | accepted | accepted | accepted | drawn as sent |

### 3. Spinners

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| spinner by timer: `$.clock.every` + `$.ui.invalidate("ui.render")`, the hook draws the frame the clock is at | g10 | accepted | accepted | accepted | accepted | the drawing followed each invalidate; timer every 100 ms: the frame changed after 100 ms; in one mocked second the timer fired 10 times and the hook drew 10 times; timer every 10 ms: the frame changed after 100 ms; in one mocked second the timer fired 100 times and the hook drew 100 times; timer eve… |
| redraw rate limit: are invalidates that come faster than the documented rate folded? | g10 | cannot show | cannot show | cannot show | cannot show | the kit drew once for every invalidate, even 1000 in one mocked second (timer every 1 ms: the frame changed after 100 ms; in one mocked second the timer fired 1000 times and the hook drew 1000 times): it folds nothing, so the documented limit ("ten a second at most, thirty in the terminal for a show… |
| spinner by `Client`: a surface module turns the frame on its own clock (`surface.every`) | g10 | **refused** R8 | **refused** R8 | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |

### 4. Elements and their props

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| Box, empty |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box flexDirection="row" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box flexDirection="column" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box mono (a fixed-width face off the terminal) | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Box flexWrap="wrap" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box gap={1} |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box gap="sm" |  | accepted | accepted | accepted, changed | accepted | differs: see "Differences between surfaces" |
| Box borderStyle="round" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box backgroundColor="#303030" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box width={20} height={1} | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Box paddingX={1} |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box justifyContent="space-between" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Box overflow="hidden" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Box title="…" (no such prop: a native tooltip?) | f01 | **refused** R10 | **refused** R10 | **refused** R10 | **refused** R10 |  |
| a bare string as the whole answer |  | **refused** R11 | **refused** R11 | **refused** R11 | **refused** R11 |  |
| Text wrap="wrap" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate-end" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate-middle" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate-start" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="truncate" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="end" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="middle" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="clip" | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text wrap="ellipsis" (not one of the spellings) | g14 | **refused** R13 | **refused** R13 | **refused** R13 | **refused** R13 |  |
| Text maxLines={1} | g14 | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="caption" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="footnote" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="body" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="heading" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text size="title" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text weight="regular" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text weight="medium" |  | accepted | accepted | accepted | accepted | drawn as sent |
| Text weight="semibold" |  | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Text weight="bold" |  | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Text mono | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Text tabular (digits of one width) | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| Text title="…" (no such prop: a native tooltip?) | f01 | **refused** R15 | **refused** R15 | **refused** R15 | **refused** R15 |  |
| Button (label, with chrome) | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button plain | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button variant="primary" |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button variant="secondary" |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button hotkey="1" | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button hotkey="m" | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button hotkey="M" (uppercase) | f11 | **refused** R16 | **refused** R16 | **refused** R16 | **refused** R16 |  |
| Button hotkey="ctrl+m" (a chord) | f11 | **refused** R16 | **refused** R16 | **refused** R16 | **refused** R16 |  |
| Button action="app:cycleDiffBase" (an engine keybinding action) | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button action="surface-probe:nothing" (an unknown action) | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button role="dismiss" |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button autoFocus | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button dimColor |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button with one Text child (a coloured mark) |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button with two Text children |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button with a string and a Text child |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button with one string child and no key |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button with a Text child and neither key nor label |  | **refused** R18 | **refused** R18 | **refused** R18 | **refused** R18 |  |
| Button holding a Box (a card) |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button inside a Button |  | **refused** R19 | **refused** R19 | **refused** R19 | **refused** R19 |  |
| two Buttons under one key |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button color="red" (no such prop) |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button tooltip="…" (no such prop) | f01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button title="…" (no such prop) | f01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button disabled (no such prop) |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Link href="https://…" | f05 | accepted | accepted | accepted | accepted | drawn as sent |
| Link href="https://…" label="PR" | f05 | accepted | accepted | accepted | accepted | drawn as sent |
| Link href="https://…" holding a coloured Text | g12 | accepted | accepted | accepted | accepted | drawn as sent |
| Link href="http://…" | f05 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="file:///…" (a folder or the transcript) | f03 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="claudectl://open/x" (the bar's own handler) | f03 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="vscode://file/…" | f04 | accepted | accepted, changed | accepted, changed | accepted, changed | differs: see "Differences between surfaces" |
| Link href="" (blank) |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root: sent <Link>, drawn <Text> holding ["nowhere"] |
| Link with a 2,048-character address |  | accepted | accepted | accepted | accepted | drawn as sent |
| Link with a 3,000-character address |  | **refused** R21 | **refused** R21 | **refused** R21 | **refused** R21 |  |
| Progress value={0.5} |  | **refused** R22 | **refused** R22 | **refused** R22 | **refused** R22 |  |
| Progress with no value (a task with no known end: the engine's own spinner) | g10 | **refused** R22 | **refused** R22 | **refused** R22 | **refused** R22 |  |
| Input |  | **refused** R23 | **refused** R23 | **refused** R23 | **refused** R23 |  |
| Select (a model or effort picker) | f08 | **refused** R24 | **refused** R24 | **refused** R24 | **refused** R24 |  |
| Code |  | **refused** R25 | **refused** R25 | **refused** R25 | **refused** R25 |  |
| Markdown |  | **refused** R26 | **refused** R26 | **refused** R26 | **refused** R26 |  |
| Markdown with a link and onLinkPress | f05 | **refused** R26 | **refused** R26 | **refused** R26 | **refused** R26 |  |
| Image (one RGBA pixel) |  | **refused** R27 | **refused** R27 | **refused** R27 | **refused** R27 |  |
| Svg (a still picture) |  | accepted, **drawn empty** | **refused** R28 | **refused** R28 | **refused** R28 | differs: see "Differences between surfaces" |
| Svg isInteractive, with a <title> tooltip and a SMIL animation | f01 | accepted, **drawn empty** | **refused** R28 | **refused** R28 | **refused** R28 | differs: see "Differences between surfaces" |
| Raster, one cell: █ | g06 | **refused** R29 | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Raster, one cell: ⠿ (braille) | g07 | **refused** R29 | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Raster, one cell: ⚡ (a BMP symbol that may take two cells) | g03 | **refused** R29 | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Raster, one cell: 📒 (an emoji outside the BMP) | g01 | **refused** R29 | accepted, **drawn empty** | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Tooltip (is there such an element?) | f01 | **refused** R32 | **refused** R32 | **refused** R32 | **refused** R32 |  |
| Spinner (is there such an element?) | g10 | **refused** R33 | **refused** R33 | **refused** R33 | **refused** R33 |  |
| Icon (is there such an element?) |  | **refused** R34 | **refused** R34 | **refused** R34 | **refused** R34 |  |
| the element table: the names `$.ui.resolve(e)` holds, in its order |  | accepted | accepted | accepted | accepted | differs: see "Differences between surfaces" |
| Client (a region a surface module of the mod draws) | g10 | **refused** R8 | **refused** R8 | accepted, **drawn empty** | accepted, **drawn empty** | differs: see "Differences between surfaces" |
| Shader around an Svg |  | accepted, **drawn empty** | **refused** R36 | **refused** R28 | **refused** R36 | differs: see "Differences between surfaces" |

### 5. Tooltip substitutes (hover)

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| tooltip substitute: keyed Box, absolute child drawn display="none" with hover display="flex" | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| the same card with a border and a background | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| the same card under a Box with no key (and no scope) | f01 | **refused** R38 | **refused** R38 | **refused** R38 | **refused** R38 |  |
| the card revealed by a hover scope instead of a keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| a hidden Box in the flow revealed on hover (it would move its siblings) | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| the card over a plain Button (a mark that is pressed and explained) | f01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Box position="absolute" with no hover | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Box display="none" with no hover | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Box hover={{ backgroundColor }} on a keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Text hover={{ color, underline }} inside a keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Text hover outside any keyed Box, no scope | f01 | **refused** R40 | **refused** R40 | **refused** R40 | **refused** R40 |  |
| Text hover naming a scope, outside any keyed Box | f01 | accepted | accepted | accepted | accepted | drawn as sent |
| Button hover inside a keyed Box | f01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| Button hover outside any keyed Box, no scope | f01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| a hover display="flex" Box inside a Button | f01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |

### 6. Presses, and the calls a press makes

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| press a plain Button | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| press a Button with chrome | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| press a Button with a Text child | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| press a Button that has a hotkey (the kit presses by key name, not by the hotkey) | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| press a plain Button whose only address is its one-glyph label (📒) | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| press a Button role="dismiss" |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| press a Button under a hover card (keyed Box) | f01 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| press a Link element (the kit has an act for Buttons and Markdown links only) | f05 | cannot show | cannot show | cannot show | cannot show | the tree stands, but the kit's press rejected: HooksError: press: no Button of surface-probe keyed "PR" is drawn in this StatusLine on the terminal surface |
| press a link a Markdown drew (onLinkPress) | f05 | **refused** R26 | **refused** R26 | **refused** R26 | **refused** R26 |  |
| type into an Input and press Enter (onSubmit) |  | **refused** R23 | **refused** R23 | **refused** R23 | **refused** R23 |  |
| pick an option of a Select (onSelect): a model picker | f08 | **refused** R24 | **refused** R24 | **refused** R24 | **refused** R24 |  |
| from onPress: `$.ui.copy({ text, surface: press.surface })` (copy the session id) | f02 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.ui.copy({ text })` with no surface named | f02 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.ui.toast(text)` |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.ui.toast(text, { place: "bar", key })` |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.ui.status("x")` |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.command.run({ command: "model", args: "sonnet" })` | f08 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.tool.call({ tool: "SwitchModel", model })` | f08 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.command.run({ command: "effort", args: "high" })` | f09 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.session.compact()` | f10 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.process.run([opener, folder])` (open a folder) | f03 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.process.run(["code", folder])` (open in VS Code) | f04 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.process.run([terminal, "-e", "claude"])` (start a new session) | f06 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.process.run([opener, transcript])` (show the transcript or logs) | f07 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| from onPress: `$.ui.focus({ requestId, key })` onto another Button of the site | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |

### 7. Limits

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| rows beyond maxRows: a column of 25 Text rows (the band is given maxRows 10, the status line 5) |  | accepted | accepted | accepted | accepted | drawn as sent; 25 of 25 rows are in the drawing the kit holds |
| 500 plain Buttons in one row |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| 500 Links in one row |  | accepted | accepted | accepted | accepted | drawn as sent; 500 of 500 Links are in the drawing the kit holds |
| 36 Buttons each with a hotkey of its own (0-9, a-z) | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| two Buttons on one hotkey | f11 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| one Text of 5,000 characters | g14 | accepted | accepted | accepted | accepted | drawn as sent; all 1 Text(s) read back whole, 5000 code units each |
| one Text of 100,000 characters |  | accepted | accepted | accepted | accepted | drawn as sent; all 1 Text(s) read back whole, 100000 code units each |
| one Text of 100,001 characters |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root/0: sent a text of 100001 code units, drawn one of 100031; they agree for the first 100000, then the drawn one reads "\n… 1 more characters, not drawn"; 0 Text(s) read back whole (100001 code units each); 1 did not: lengths [100031], the first ending "xxxxxxxxxxxxxxxxx\n… |
| 30 Texts of 5,000 characters each (150,000 in the tree) |  | accepted, changed | accepted, changed | accepted, changed | accepted, changed | DRAWN DIFFERS FROM SENT: root/20/0: sent a text of 5000 code units, drawn one of 34; they agree for the first 0, then the drawn one reads "\n… 5000 more characters, not drawn"; root/21/0: sent a text of 5000 code units, drawn one of 0; they agree for the first 0, then the drawn one reads ""; root/22… |
| a Button with a 5,000-character label |  | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| nesting 40 deep: 40 Boxes around one Text |  | **refused** R43 | **refused** R43 | **refused** R43 | **refused** R43 |  |
| the deepest nesting that stands (Boxes around one Text, tried from 1 up to 45) |  | accepted | accepted | accepted | accepted | 31 Boxes around one Text stand; 32 Boxes were refused: the hook's answer was refused (its .catch read next.error, kind "throw"): returned a tree StatusLine refuses: deeper than 32 |
| one Box of 20,001 Texts |  | **refused** R45 | **refused** R45 | **refused** R45 | **refused** R45 |  |
| the most Texts one Box holds (9,998 to 10,001 tried; the types: "20,000 nodes") |  | accepted | accepted | accepted | accepted | 9998 Texts stand; 9999 Texts stand; 10000 Texts were refused (returned a tree StatusLine refuses: more than 20000 nodes); 10001 Texts were refused (returned a tree StatusLine refuses: more than 20000 nodes). Each Text here holds one string, which the count seems to take as a node too |

### 8. The status line site

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| rewrite `text`: plain words |  | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 17 code units. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: null (no line) |  | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: null. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: an empty string |  | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 0 code units. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: every glyph sample of the chart in one line | g01 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 213 code units. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: SGR colours (ESC[31m … ESC[0m) | g11 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 45 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: SGR 256-colour (ESC[38;5;143m), the bar's "256:143" | g11 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 37 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: SGR true colour (ESC[38;2;r;g;bm) | g11 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 26 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: SGR underline + cyan (the link look) | g12 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 22 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: an OSC 8 link to https://, ended by ST | f05 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 43 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: an OSC 8 link to https://, ended by BEL | f05 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 41 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: an OSC 8 link to claudectl://open/… (the bar's click handler) | f03 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 51 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: an OSC 8 link to file:///… | f03 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 44 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: other escape sequences (erase line, cursor up, an OSC 52 clipboard write) |  | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 23 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: two lines | g13 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 17 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: six lines (maxRows is 5) | g14 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 11 code units, control characters and escape sequences included. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: one line of 5,000 characters (columns is 120) | g14 | accepted | accepted | accepted | accepted | next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: 5000 code units. What the engine then paints or drops is not the kit's to show |
| rewrite `text`: a number in place of the string |  | **refused** R46 | **refused** R46 | **refused** R46 | **refused** R46 |  |
| answer an empty Box (hide the line) |  | accepted | accepted | accepted | accepted | drawn as sent |
| answer one Text |  | accepted | accepted | accepted | accepted | drawn as sent |
| answer one Link (https) | f05 | accepted | accepted | accepted | accepted | drawn as sent |
| answer a row Box of coloured Texts and a Link (the bar as a tree) | g11 | accepted | accepted | accepted | accepted | drawn as sent |
| answer a column Box of two rows (the two-line bar) | g13 | accepted | accepted | accepted | accepted | drawn as sent |
| answer a Button (the doc: "it never takes the keys") | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| answer a row with a Text and a Button | f12 | **refused** R1 | **refused** R1 | **refused** R1 | **refused** R1 |  |
| mount the site with the hook answering `next(e)` alone |  | accepted | accepted | accepted | accepted | the kit mounted the site on this surface and holds {"type":"engine","ref":1}; keepsBeneath() says true. Whether a real session raises this site on this surface is not the kit's to show (the types say: terminal only) |
| answer a column Box holding `await next(e)` and a Text of the mod's (a row added under the line) |  | accepted | accepted | accepted | accepted | the kit mounted the site on this surface and holds {"type":"Box","props":{"flexDirection":"column"},"children":[{"type":"engine","ref":1},{"type":"Text","children":["a row of the mod"]}],"part":{"plugin":"surface-probe"}}; keepsBeneath() says true. Whether a real session raises this site on this sur… |
| what the hook is handed at this site (`e.surface`, `e.viewport`, `e.props`) |  | accepted | accepted | accepted | accepted | the hook was handed {"surface":"terminal","component":"StatusLine","plugin":null,"viewport":null,"props":{"text":"what the statusLine command printed","isManaged":false,"isWorking":false,"maxRows":5,"columns":120}} |

### 9. `$.ui.status` and `$.ui.toast` from a hook

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| `$.ui.status` called while the site's `ui.render` hook draws |  | accepted | accepted | accepted | accepted | the hook drew its tree and its $.ui.status call reached this test's ui.status hook 1 time(s) with {"text":"pinned while drawing"} |

### 10. What the kit cannot be asked

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| terminal fullscreen against the main screen (classic): every tree probe of 1, 2, 4 and 5 drawn under `viewport.isFullscreen` true and false |  | cannot show | · | · | · | 169 tree probes gave the same answer under both: the kit hands the hook the viewport it is given and validates the same either way, so what differs between the two terminal modes (mouse clicks, hover, where the band sits) is not the kit's to show |
| is this site raised at all on this surface in a real session? |  | cannot show | cannot show | cannot show | cannot show | the kit mounts whatever site a test names on whatever surface it names; it models no session, so it cannot say which sites a surface asks for (the types: AbovePrompt "Raised on every attached surface", StatusLine "Raised on the terminal surface only") |
| paint: how many cells each glyph takes, and whether the row keeps its columns | g13 | cannot show | cannot show | cannot show | cannot show | the kit never paints: it holds the tree as data and measures nothing (a Raster is the one place the engine itself refuses a glyph by width) |
| paint: whether a glyph shows as the picture meant (emoji or text presentation, a joined emoji as one picture, the font) | g02 | cannot show | cannot show | cannot show | cannot show | the kit never paints; the strings arrive whole, and what a terminal font or an app's web view then shows is theirs |
| paint: text cut with … where the cell is too narrow, rows past maxRows scrolled or cut | g14 | cannot show | cannot show | cannot show | cannot show | the kit takes `wrap` and `maxLines` as props and lays nothing out, so no cut is ever made |
| paint: what a surface draws for a colour string it was sent | g11 | cannot show | cannot show | cannot show | cannot show | the kit checks the string's spelling only; "What a surface draws for one it does not know is its own" |
| what a click on a Link opens (a browser, a folder, a custom scheme's handler) | f05 | cannot show | cannot show | cannot show | cannot show | opening a Link is the surface's act, not the mod's: no event reaches the mod and the kit has no act that clicks one |
| pointer: does resting on the glyph show the hover card or restyle the text? | f01 | cannot show | cannot show | cannot show | cannot show | hover runs on the surface with no hook; the kit's `pointer` act reaches a Client's region only |
| input: does the keyboard reach the Button (focus chord, Tab, Enter, its hotkey)? | f11 | cannot show | cannot show | cannot show | cannot show | the kit's `press` names a Button by key and stands for "the person activating it"; its `key` act reaches a Client only, so no chord, focus ring or hotkey is exercised |
| input: does a mouse click reach the Button? | f12 | cannot show | cannot show | cannot show | cannot show | the same `press` stands for a click; whether a surface reports clicks at all (the types name the fullscreen terminal) is outside the kit |

## No container: calls a hook makes, and questions about the session

Nothing is drawn here: these rows are calls a hook makes on `$`, and questions the kit has no session to answer.

### 9. `$.ui.status` and `$.ui.toast` from a hook

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| `$.ui.status` from a session.start hook: 1 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 1 of 1 code units |
| `$.ui.status` from a session.start hook: 2,000 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 2000 of 2000 code units |
| `$.ui.status` from a session.start hook: 2,001 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 2001 of 2001 code units |
| `$.ui.status` from a session.start hook: 10,000 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 10000 of 10000 code units |
| `$.ui.status` from a session.start hook: 10,001 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 10001 of 10001 code units |
| `$.ui.status` from a session.start hook: 100,000 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 100000 of 100000 code units |
| `$.ui.status` from a session.start hook: every glyph sample of the chart |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 213 of 213 code units |
| `$.ui.status` from a session.start hook: a text holding an SGR escape |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 12 of 12 code units |
| `$.ui.status` from a session.start hook: a text of two lines |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.status hook (standing for the engine) received the text whole: 7 of 7 code units |
| `$.ui.toast` from a session.start hook: 1 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 1 of 1 code units |
| `$.ui.toast` from a session.start hook: 2,000 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 2000 of 2000 code units |
| `$.ui.toast` from a session.start hook: 2,001 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 2001 of 2001 code units |
| `$.ui.toast` from a session.start hook: 10,000 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 10000 of 10000 code units |
| `$.ui.toast` from a session.start hook: 10,001 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 10001 of 10001 code units |
| `$.ui.toast` from a session.start hook: 100,000 characters |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 100000 of 100000 code units |
| `$.ui.toast` from a session.start hook: every glyph sample of the chart |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 213 of 213 code units |
| `$.ui.toast` from a session.start hook: with { place: "bar", key } |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 19 of 19 code units, with {"place":"bar","key":"checks"} |
| `$.ui.toast` from a session.start hook: with { key } and no place (the types: refused without place "bar") |  | **refused** R47 | **refused** R47 | **refused** R47 | **refused** R47 |  |
| `$.ui.toast` from a session.start hook: with { timeoutMs: 60000 } |  | accepted | accepted | accepted | accepted | called with the session started on surface="terminal"; this test's ui.toast hook (standing for the engine) received the text whole: 14 of 14 code units, with {"timeoutMs":60000} |
| is a long status or toast text cut? (the types: a toast shows its first 2,000 characters, 10,000 remotely) |  | cannot show | cannot show | cannot show | cannot show | nothing was cut above this test's hook: every text, up to 100,000 characters, arrived whole. The cut the types describe is made by the engine beneath that hook, where the kit has nothing |

### 10. What the kit cannot be asked

| probe | aspect | terminal | desktop | vscode | mobile | note |
| -- | -- | -- | -- | -- | -- | -- |
| a session handed to another surface (/rc, dispatch, a resume elsewhere): which surface draws the bar then, and is the status line command's output shown there? |  | cannot show | cannot show | cannot show | cannot show | the kit has no session, no attach or detach and no statusLine command: `mount` draws one named surface at a time. A status line seen inside the desktop app after a handoff can only be settled in a live session |
| what a call does once the API let it through (the clipboard written, the model switched, the conversation compacted, the program started) | f02 | cannot show | cannot show | cannot show | cannot show | beneath the mod there is only the test's own hook, which answers whatever the test wrote: the engine's real answer on each surface (`$.ui.copy` off the terminal, `$.process.run` in a session a desktop or an editor hosts) is not in the kit |

## Every refusal reason, verbatim

The words are the engine's or the kit's own, as the mod's `.catch` read them on `next.error.message`, as an element constructor threw them, or as the kit rejected an act. Where a refusal has no words of the engine's (a call dropped without a throw, a name the element table lacks), the probe's own sentence stands and says so.

- **R1** (248 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Button in a StatusLine, which draws only Box, Text and Link: take it out`
  - 62 probe(s): g01 as the label of a plain Button: single-code-point emoji; g02 as the label of a plain Button: emoji that need a variation selector (U+FE0F); g03 as the label of a plain Button: symbols with a text default (may be 1 or 2 cells); g04 as the label of a plain Button: joined emoji (ZWJ sequences); g05 as the label of a plain Button: circle scale (text glyphs); g06 as the label of a plain Button: bar and block heights; g07 as the label of a plain Button: braille fill; g08 as the label of a plain Button: shade blocks; g09 as the label of a plain Button: separators, arrows and signs; g10 as the label of a plain Button: spinner: placeholder frames changing over time; Button (label, with chrome); B…
- **R2** (20 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Text prop "color" must be a color (a theme key, a name, or hex)`
  - 5 probe(s): Text color="256:143" (the bar's 256-colour spelling); Text color="256:208"; Text color="ansi:yellow"; Text color="" (an empty string); Text color={143} (a number, not a string)
- **R3** (20 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Text prop "color" must be a color (a theme key, a name, or hex)`
  - 5 probe(s): Text color="256:143" (the bar's 256-colour spelling); Text color="256:208"; Text color="ansi:yellow"; Text color="" (an empty string); Text color={143} (a number, not a string)
- **R4** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Text prop "backgroundColor" must be a color (a theme key, a name, or hex)`
  - 1 probe(s): Text backgroundColor="256:143"
- **R5** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Text prop "backgroundColor" must be a color (a theme key, a name, or hex)`
  - 1 probe(s): Text backgroundColor="256:143"
- **R6** (8 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: a text child holds a control character (an escape sequence)`
  - 2 probe(s): Text whose words hold an SGR escape (ESC[31m…ESC[0m); Text whose words hold an OSC 8 link escape
- **R7** (8 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: a text child holds a control character (an escape sequence)`
  - 2 probe(s): Text whose words hold an SGR escape (ESC[31m…ESC[0m); Text whose words hold an OSC 8 link escape
- **R8** (4 cells; statusline; only terminal, desktop)
  - `returned a tree StatusLine refuses: Client in a StatusLine, which draws only Box, Text and Link: take it out`
  - 2 probe(s): spinner by `Client`: a surface module turns the frame on its own clock (`surface.every`); Client (a region a surface module of the mod draws)
- **R9** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Box prop "title" is not allowed`
  - 1 probe(s): Box title="…" (no such prop: a native tooltip?)
- **R10** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Box prop "title" is not allowed`
  - 1 probe(s): Box title="…" (no such prop: a native tooltip?)
- **R11** (8 cells; band and statusline; all four surfaces)
  - `returned something that is not a tree element`
  - 1 probe(s): a bare string as the whole answer
- **R12** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Text prop "wrap" must be one of wrap, end, middle, truncate-end, truncate, truncate-middle, truncate-start, clip`
  - 1 probe(s): Text wrap="ellipsis" (not one of the spellings)
- **R13** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Text prop "wrap" must be one of wrap, end, middle, truncate-end, truncate, truncate-middle, truncate-start, clip`
  - 1 probe(s): Text wrap="ellipsis" (not one of the spellings)
- **R14** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Text prop "title" is not allowed`
  - 1 probe(s): Text title="…" (no such prop: a native tooltip?)
- **R15** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Text prop "title" is not allowed`
  - 1 probe(s): Text title="…" (no such prop: a native tooltip?)
- **R16** (16 cells; band and statusline; all four surfaces)
  - `JSX element <Button key="b"> hotkey must be one digit 0-9, one lowercase letter a-z or one ASCII punctuation mark (/ ? . [ -)`
  - 2 probe(s): Button hotkey="M" (uppercase); Button hotkey="ctrl+m" (a chord)
- **R17** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Button "b" action "surface-probe:nothing" is not one of the engine's keybinding actions (app:cycleDiffBase, app:diffFileListDown)`
  - 1 probe(s): Button action="surface-probe:nothing" (an unknown action)
- **R18** (8 cells; band and statusline; all four surfaces)
  - `JSX element <Button> needs a key: its address, what e.element carries at ui.press (the label when absent; a Button of other children than one string has a label or a key)`
  - 1 probe(s): Button with a Text child and neither key nor label
- **R19** (8 cells; band and statusline; all four surfaces)
  - `JSX element <Button key="outer"> holds strings, Text, Box, Image and a still Svg, not <Button>`
  - 1 probe(s): Button inside a Button
- **R20** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Link href longer than 2048 characters as written`
  - 1 probe(s): Link with a 3,000-character address
- **R21** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Link href longer than 2048 characters as written`
  - 1 probe(s): Link with a 3,000-character address
- **R22** (8 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Progress in a StatusLine, which draws only Box, Text and Link: take it out`
  - 2 probe(s): Progress value={0.5}; Progress with no value (a task with no known end: the engine's own spinner)
- **R23** (8 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Input in a StatusLine, which draws only Box, Text and Link: take it out`
  - 2 probe(s): Input; type into an Input and press Enter (onSubmit)
- **R24** (8 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Select in a StatusLine, which draws only Box, Text and Link: take it out`
  - 2 probe(s): Select (a model or effort picker); pick an option of a Select (onSelect): a model picker
- **R25** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Code in a StatusLine, which draws only Box, Text and Link: take it out`
  - 1 probe(s): Code
- **R26** (12 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Markdown in a StatusLine, which draws only Box, Text and Link: take it out`
  - 3 probe(s): Markdown; Markdown with a link and onLinkPress; press a link a Markdown drew (onLinkPress)
- **R27** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Image in a StatusLine, which draws only Box, Text and Link: take it out`
  - 1 probe(s): Image (one RGBA pixel)
- **R28** (7 cells; statusline; only desktop, vscode, mobile)
  - `returned a tree StatusLine refuses: Svg in a StatusLine, which draws only Box, Text and Link: take it out`
  - 3 probe(s): Svg (a still picture); Svg isInteractive, with a <title> tooltip and a SMIL animation; Shader around an Svg
- **R29** (4 cells; statusline; only terminal)
  - `returned a tree StatusLine refuses: Raster in a StatusLine, which draws only Box, Text and Link: take it out`
  - 4 probe(s): Raster, one cell: █; Raster, one cell: ⠿ (braille); Raster, one cell: ⚡ (a BMP symbol that may take two cells); Raster, one cell: 📒 (an emoji outside the BMP)
- **R30** (1 cells; band; only terminal)
  - `returned a tree AbovePrompt refuses: Raster "r" cell 0 holds U+26A1, which is not one printable width-1 code point (a control, combining or wide character)`
  - 1 probe(s): Raster, one cell: ⚡ (a BMP symbol that may take two cells)
- **R31** (1 cells; band; only terminal)
  - `returned a tree AbovePrompt refuses: Raster "r" cell 0 holds code point 128210, beyond the Basic Multilingual Plane`
  - 1 probe(s): Raster, one cell: 📒 (an emoji outside the BMP)
- **R32** (8 cells; band and statusline; all four surfaces)
  - `the table $.ui.resolve(e) answers holds no <Tooltip>, so the mod had nothing to build (the probe's own words, not the engine's)`
  - 1 probe(s): Tooltip (is there such an element?)
- **R33** (8 cells; band and statusline; all four surfaces)
  - `the table $.ui.resolve(e) answers holds no <Spinner>, so the mod had nothing to build (the probe's own words, not the engine's)`
  - 1 probe(s): Spinner (is there such an element?)
- **R34** (8 cells; band and statusline; all four surfaces)
  - `the table $.ui.resolve(e) answers holds no <Icon>, so the mod had nothing to build (the probe's own words, not the engine's)`
  - 1 probe(s): Icon (is there such an element?)
- **R35** (2 cells; band; only desktop, mobile)
  - `returned a tree AbovePrompt refuses: a Shader outside a Backdrop: take it out`
  - 1 probe(s): Shader around an Svg
- **R36** (2 cells; statusline; only desktop, mobile)
  - `returned a tree StatusLine refuses: a Shader outside a Backdrop: take it out`
  - 1 probe(s): Shader around an Svg
- **R37** (8 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Box hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`
  - 2 probe(s): the same card under a Box with no key (and no scope); a hover display="flex" Box inside a Button
- **R38** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Box hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`
  - 1 probe(s): the same card under a Box with no key (and no scope)
- **R39** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Text hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`
  - 1 probe(s): Text hover outside any keyed Box, no scope
- **R40** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: Text hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`
  - 1 probe(s): Text hover outside any keyed Box, no scope
- **R41** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: Button "m" hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`
  - 1 probe(s): Button hover outside any keyed Box, no scope
- **R42** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: deeper than 32`
  - 1 probe(s): nesting 40 deep: 40 Boxes around one Text
- **R43** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: deeper than 32`
  - 1 probe(s): nesting 40 deep: 40 Boxes around one Text
- **R44** (4 cells; band; all four surfaces)
  - `returned a tree AbovePrompt refuses: more than 20000 nodes`
  - 1 probe(s): one Box of 20,001 Texts
- **R45** (4 cells; statusline; all four surfaces)
  - `returned a tree StatusLine refuses: more than 20000 nodes`
  - 1 probe(s): one Box of 20,001 Texts
- **R46** (4 cells; statusline; all four surfaces)
  - `surface-probe: next() passed an argument with a props.text that is a number, not a string or null`
  - 1 probe(s): rewrite `text`: a number in place of the string
- **R47** (4 cells; none; all four surfaces)
  - `dropped without a throw: the call returned undefined and never reached the hook beneath the mod (the probe's own words; the engine tells the mod nothing)`
  - 1 probe(s): `$.ui.toast` from a session.start hook: with { key } and no place (the types: refused without place "bar")
