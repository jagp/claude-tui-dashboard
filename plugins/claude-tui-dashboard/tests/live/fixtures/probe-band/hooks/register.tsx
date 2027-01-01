// Test fixture for tests/live: a band above the prompt holding small Buttons.
// Each press is recorded in $.state and drawn back in the band, so the harness
// reads from the screen which Button the engine pressed, and what the engine
// answered where the press asked it for something.
//
//   A B ◆ 📁 C  record their own name: A, B, D, P, C (C also has the hotkey
//             "c"; the emoji is two cells wide, so a click on a Button to its
//             right shows whether the test's columns and the engine's agree)
//   M         model "sonnet" through the SwitchModel tool     ($.tool.call)
//   N         model "sonnet" through the /model command       ($.command.run)
//   E         effort "high" through the SwitchModel tool      ($.tool.call)
//   F         effort "high" through the /effort command       ($.command.run)
//   K         compacts the conversation                       ($.session.compact)
//   I         writes facts about the session to the debug log ($.ui.log)
//
// The band's note holds the last answer, cut short; the whole answer goes to
// the debug log on a line that starts "live-probe answer".
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Presses } from '../types'

const none: Presses = []
const presses = atom({ plugin: 'live-probe', key: 'presses' } as const, none)
const note = atom({ plugin: 'live-probe', key: 'note' } as const, '')

export const register: Register = on => {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const pressed = await read($, presses)
    const said = await read($, note)
    const { Box, Button, Text } = $.ui.resolve(e)

    const record = (name: string) => () => update($, presses, all => [...all, name])

    // Runs one request to the engine and reports how it ended: the value it
    // resolved to, or the error it rejected with.
    const ask = (name: string, request: () => Promise<unknown>) => async () => {
      await update($, presses, all => [...all, name])
      let answer: string

      try {
        answer = `ok ${JSON.stringify(await request())}`
      } catch (error) {
        answer = `threw ${String(error)}`
      }

      const model = await $.session.model()
      $.ui.log(`live-probe answer ${name} model=${model} ${answer}`, { to: 'debug' })
      await update($, note, () => `${name}:${answer.slice(0, 48)}`)
    }

    const facts = async () => {
      const tools = (await $.tool.list()).map(tool => tool.name)
      const commands = (await $.command.list()).map(command => command.name)
      // Rows that name a credential are left out: the debug log masks their
      // values, and the mask would break the JSON this is written as.
      const rows = (await $.config.list())
        .filter(row => !/key|token|secret|password/i.test(row.key))
        .map(row => `${row.key}=${String(row.value)}`)

      return {
        model: await $.session.model(),
        surfaces: await $.session.surfaces(),
        isFullscreen: e.viewport?.isFullscreen,
        hasSwitchModelTool: tools.includes('SwitchModel'),
        hasModelCommand: commands.includes('model'),
        hasEffortCommand: commands.includes('effort'),
        hasCompactCommand: commands.includes('compact'),
        tools,
        rows,
      }
    }

    return (
      <Box gap="sm">
        <Text dimColor>probe</Text>
        <Button key="a" plain label="A" onPress={record('A')} />
        <Button key="b" plain label="B" onPress={record('B')} />
        <Button key="diamond" plain label="◆" onPress={record('D')} />
        <Button key="folder" plain label="📁" onPress={record('P')} />
        <Button key="c" plain label="C" hotkey="c" onPress={record('C')} />
        <Button
          key="model-tool"
          plain
          label="M"
          onPress={ask('M', () => $.tool.call({ tool: 'SwitchModel', model: 'sonnet' }))}
        />
        <Button
          key="model-command"
          plain
          label="N"
          onPress={ask('N', () => $.command.run({ command: 'model', args: 'sonnet' }))}
        />
        <Button
          key="effort-tool"
          plain
          label="E"
          onPress={ask('E', () => $.tool.call({ tool: 'SwitchModel', effort: 'high' }))}
        />
        <Button
          key="effort-command"
          plain
          label="F"
          onPress={ask('F', () => $.command.run({ command: 'effort', args: 'high' }))}
        />
        <Button key="compact" plain label="K" onPress={ask('K', () => $.session.compact())} />
        <Button key="facts" plain label="I" onPress={ask('I', facts)} />
        <Text dimColor>
          pressed={pressed.length === 0 ? 'none' : pressed.join('')} {said}
        </Text>
      </Box>
    )
  })
}
