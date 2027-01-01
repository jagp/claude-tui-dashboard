'use strict'
// Live proof that the harness can press a mod's Buttons in a REAL interactive
// Claude Code session and check the session's state after each press.
//
//   node spike.live.js            every scenario
//   node spike.live.js A D        only the scenarios named
//
// Each scenario starts its own stand-in model server and its own session (fresh
// temporary home, configuration and project folders). One line is printed per
// step: PASS, FAIL, FINDING or INFO (see runner.js).

const path = require('node:path')

const { main, scenario, turn, assert, unexpectedAuth, sleep } = require('./runner.js')

const SPIKE_MOD = path.join(__dirname, 'fixtures', 'spike-band')
const PROBE_MOD = path.join(__dirname, 'fixtures', 'probe-band')

// ---------------------------------------------------------------------------
// What a test does with a session
// ---------------------------------------------------------------------------

/** Runs `/model <name>`; answers the engine's "Switch model?" question when it asks. */
async function slashModel(session, name) {
  await session.waitForPrompt()
  await session.submit(`/model ${name}`)
  const done = new RegExp(`Set model to [^\\n]*${name}`, 'i')
  const first = await session.waitUntil(
    () => (session.has('Switch model?') ? 'asked' : session.has(done) ? 'done' : null),
    15000,
    `an answer to /model ${name}`,
  )
  if (first === 'asked') {
    await session.key('enter')
    await session.waitFor(done, 15000)
  }
  await session.waitForPrompt()
  return { asked: first === 'asked', line: session.find(done).text }
}

// The probe band: `probe A B ◆ 📁 c: C M N E F K I pressed=<names> <note>`
const probe = {
  row: session => {
    const hit = session.find('pressed=')
    return hit === null ? null : hit.row
  },
  text: session => {
    const row = probe.row(session)
    return row === null ? '' : session.screen()[row - 1]
  },
  pressed: session => {
    const match = /pressed=(\S+)/.exec(probe.text(session))
    return match === null || match[1] === 'none' ? '' : match[1]
  },
  // The Button the focus ring is on, by its drawn text ('' when the band has no focus).
  focus: session => {
    const row = probe.row(session)
    if (row === null) return ''
    return session
      .highlighted({ row })
      .map(run => run.text.trim())
      .join('|')
  },
  async waitFocus(session, label) {
    await session.waitUntil(() => probe.focus(session) === label, 5000, `the focus ring on "${label}"`)
  },
  async waitPressed(session, names) {
    await session.waitUntil(() => probe.pressed(session) === names, 8000, `pressed=${names}`)
  },
  async click(session, glyph) {
    const row = probe.row(session)
    const hit = session.find(glyph, { row })
    assert(hit !== null, `the Button "${glyph}" is not in the band`)
    return session.click(hit.col, hit.row)
  },
  // The engine's answer to a press, from the debug log line the fixture writes.
  answer(session, name) {
    const lines = session.debugText().split(/\r?\n/).filter(line => line.includes(`live-probe answer ${name} `))
    if (lines.length === 0) return null
    const match = /live-probe answer \S+ model=(\S+) (ok|threw) (.*)$/.exec(lines[lines.length - 1])
    return match === null ? null : { model: match[1], ok: match[2] === 'ok', text: match[3] }
  },
  async waitAnswer(session, name, timeoutMs = 15000) {
    return session.waitUntil(() => probe.answer(session, name), timeoutMs, `the engine's answer to the press of ${name}`)
  },
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

async function scenarioA() {
  await scenario('A', 'keyboard path (spike band; the screen the product picks by itself)', { pluginDir: SPIKE_MOD }, async (ctx, t) => {
    const { session } = ctx
    await t.step(1, 'the session reaches the prompt with no dialog in the way', async () => {
      await session.waitForPrompt(30000)
    })
    for (const seed of session.seeded) t.info(1, `pre-seeded ${seed.file}: ${seed.reason}`)
    t.info(1, `the child's whole environment (${Object.keys(session.env).length} variables, none inherited but PATH and SHELL): ${Object.keys(session.env).sort().join(' ')}`)
    const modes = session.modes()
    t.finding(
      2,
      `with no switch set, this build starts on the ${modes.altScreen ? 'fullscreen (alternate) screen' : 'main screen'}` +
        ` (alternate screen ${modes.altScreen ? 'on' : 'off'}, mouse tracking "${modes.mouse}")`,
    )
    await t.step(3, 'the mod was loaded from --plugin-dir and the debug log names no skipped hook of it', async () => {
      await session.waitUntil(
        () => /hooks module turn-band@inline loaded/.test(session.debugText()),
        10000,
        'the load line of turn-band in the debug log',
      )
      const bad = session
        .debugText()
        .split(/\r?\n/)
        .filter(line => /turn-band/.test(line) && /skipped|refused|failed to load/i.test(line))
      assert(bad.length === 0, `debug log: ${bad[0]}`)
    })
    await t.step(4, 'a prompt ("hi") gets the stand-in reply: a whole turn completes', async () => {
      const request = await turn(ctx, 'hi')
      return `request named model ${request.model}, effort ${request.effort}`
    })
    await t.step(5, 'the band row appears above the prompt after the turn', async () => {
      await session.waitFor('Last turn:', 10000)
      await session.waitFor('[ Hide ]', 10000)
      const row = session.find('Last turn:').row
      return `"${session.screen()[row - 1].trim().replace(/\s{2,}/g, ' … ')}"`
    })
    await t.step(6, 'ctrl+x then tab gives the band the keyboard: Hide is drawn inverse', async () => {
      await session.keys('ctrl+x', 'tab')
      await session.waitUntil(() => session.styleOf('Hide') && session.styleOf('Hide').inverse, 5000, 'the focus ring on Hide')
    })
    await t.step(7, 'Enter presses the focused Hide button: the row disappears', async () => {
      await session.key('enter')
      await session.waitForGone('Last turn:', 8000)
    })
    await t.step(8, 'the session takes the next prompt, and the row stays hidden (state kept)', async () => {
      await turn(ctx, 'again')
      await sleep(600)
      assert(!session.has('Last turn:'), 'the row came back after the second turn')
    })
  })
}

async function scenarioB() {
  await scenario('B', 'mouse path, fullscreen (CLAUDE_CODE_NO_FLICKER=1)', { pluginDir: SPIKE_MOD, fullscreen: true }, async (ctx, t) => {
    const { session } = ctx
    await t.step(1, 'fullscreen is selected and detected: alternate screen on, click reports asked for', async () => {
      await session.waitForPrompt(30000)
      const modes = session.modes()
      assert(modes.altScreen, 'the alternate screen is off')
      assert(modes.mouse === 'any' || modes.mouse === 'drag', `mouse tracking is "${modes.mouse}"`)
      assert(modes.sgrMouse, 'SGR (1006) mouse reports were not asked for')
      return `mouse tracking "${modes.mouse}", SGR reports; modes set: ${session.modeHistory().filter(m => /h$/.test(m)).join(' ')}`
    })
    await t.step(2, 'after a turn the band row is there', async () => {
      await turn(ctx, 'hi')
      await session.waitFor('[ Hide ]', 10000)
    })
    await t.step(3, 'a click on Hide presses it: the row disappears', async () => {
      const click = await session.clickOn('Hide')
      await session.waitForGone('Last turn:', 8000)
      return `SGR press+release at column ${click.col}, row ${click.row}`
    })
  })
}

async function scenarioC() {
  await scenario('C', 'mouse path, main screen (CLAUDE_CODE_NO_FLICKER=0)', { pluginDir: SPIKE_MOD, fullscreen: false }, async (ctx, t) => {
    const { session } = ctx
    await t.step(1, 'the main screen is selected and detected: alternate screen off', async () => {
      await session.waitForPrompt(30000)
      const modes = session.modes()
      assert(!modes.altScreen, 'the alternate screen is on')
      return `mouse tracking "${modes.mouse}"; modes set: ${session.modeHistory().filter(m => /h$/.test(m)).join(' ')}`
    })
    await t.step(2, 'after a turn the band row is there', async () => {
      await turn(ctx, 'hi')
      await session.waitFor('[ Hide ]', 10000)
    })
    const click = await session.clickOn('Hide')
    await sleep(1500)
    await session.settled()
    const stillThere = session.has('Last turn:')
    const box = session.promptBox()
    if (stillThere && click.mouseTracking === 'none') {
      t.finding(
        3,
        'main screen: NO CLICKS. The product asks the terminal for no mouse reports, so a real terminal sends none; ' +
          `a click report sent anyway is ignored (the row stayed, the prompt box holds "${box ? box.text : '?'}")`,
      )
    } else if (!stillThere) {
      t.finding(3, `main screen: a click report pressed Hide (mouse tracking "${click.mouseTracking}"): this differs from the docs`)
    } else {
      t.finding(3, `main screen: mouse tracking is "${click.mouseTracking}" but the click did not press Hide`)
    }
    if (stillThere) {
      await t.step(4, 'the keyboard path works on the main screen: ctrl+x tab focuses Hide, Enter removes the row', async () => {
        await session.keys('ctrl+x', 'tab')
        await session.waitUntil(() => session.styleOf('Hide') && session.styleOf('Hide').inverse, 5000, 'the focus ring on Hide')
        await session.key('enter')
        await session.waitForGone('Last turn:', 8000)
      })
    }
  })
}

async function scenarioD() {
  await scenario('D', 'state check through the model server (/model, /effort, /compact)', { pluginDir: SPIKE_MOD }, async (ctx, t) => {
    const { server, session } = ctx
    let first
    await t.step(1, 'first turn: the server records the model and effort the session starts with', async () => {
      await session.waitForPrompt(30000)
      first = await turn(ctx, 'hi')
      assert(typeof first.model === 'string' && first.model.length > 0, 'the request named no model')
      return `model ${first.model}, effort ${first.effort}, thinking ${JSON.stringify(first.thinking)}`
    })
    let asked = false
    await t.step(2, '/model sonnet: the next request names a sonnet model', async () => {
      const answer = await slashModel(session, 'sonnet')
      asked = asked || answer.asked
      const request = await turn(ctx, 'second')
      assert(/sonnet/i.test(request.model), `the request after /model sonnet named ${request.model}`)
      assert(request.model !== first.model, 'the model did not change')
      return `screen: "${answer.line}"; request named ${request.model}`
    })
    await t.step(3, '/model opus: the next request names an opus model', async () => {
      const answer = await slashModel(session, 'opus')
      asked = asked || answer.asked
      const request = await turn(ctx, 'third')
      assert(/opus/i.test(request.model), `the request after /model opus named ${request.model}`)
      return `screen: "${answer.line}"; request named ${request.model}`
    })
    if (asked) {
      t.finding(
        4,
        'after a turn, /model first asks "Switch model?" (the conversation is cached for the current model) and waits for Enter; ' +
          'it then says the choice is "saved as your default for new sessions"',
      )
    } else {
      t.finding(4, '/model switched at once in this run: no "Switch model?" question was asked')
    }
    const target = first.effort === 'high' ? 'low' : 'high'
    let effortRan = false
    await session.waitForPrompt()
    await session.submit(`/effort ${target}`)
    const outcome = await session.waitUntil(
      () =>
        session.has(new RegExp(`Set effort level to ${target}`))
          ? 'set'
          : session.has(/Unknown (slash )?command|No such command/i)
            ? 'unknown'
            : null,
      15000,
      `an answer to /effort ${target}`,
    )
    if (outcome === 'unknown') {
      t.finding(5, 'this build has no /effort command')
    } else {
      effortRan = true
      await t.step(5, `/effort ${target}: the next request carries output_config.effort "${target}"`, async () => {
        const request = await turn(ctx, 'fourth')
        assert(request.effort === target, `the request after /effort ${target} carried effort ${JSON.stringify(request.effort)}`)
        assert(request.outputConfig && request.outputConfig.effort === target, 'effort was not in output_config')
        return `was ${JSON.stringify(first.effort)}, now ${JSON.stringify(request.effort)}; model still ${request.model}`
      })
    }
    let compaction
    await t.step(6, `/compact after ${effortRan ? 'four' : 'three'} turns: the server receives a compaction request`, async () => {
      await session.waitForPrompt()
      const from = server.requests.length
      await session.submit('/compact')
      compaction = await server.waitFor(r => r.isCompaction, 30000, from)
      await session.waitFor('Compacted', 20000)
      await session.waitForPrompt()
      return (
        `POST ${compaction.path}${compaction.query}, model ${compaction.model}, effort ${compaction.effort}, ` +
        `${compaction.messageCount} messages, ${compaction.toolCount} tools (the main loop's own system prompt and tools), ` +
        `last user message begins "${compaction.lastUserTyped.slice(0, 56).replace(/\s+/g, ' ')}…" and asks to ` +
        `"create a detailed summary of the conversation"; it carried ${compaction.carriesReplies} earlier replies`
      )
    })
    await t.step(7, 'the turn after /compact carries the summary in place of most earlier replies', async () => {
      const request = await turn(ctx, 'after-compact')
      assert(request.carriesSummary, 'the request after /compact did not carry the stand-in summary')
      assert(
        request.carriesReplies < compaction.carriesReplies,
        `the request after /compact still carried ${request.carriesReplies} of ${compaction.carriesReplies} earlier replies`,
      )
      return (
        `${request.messageCount} messages (${compaction.messageCount} before), summary present, ` +
        `of the ${compaction.carriesReplies} earlier replies (${compaction.carriedReplies.join(', ')}) only reply ${request.carriedReplies.join(', ') || 'none'} is still carried verbatim`
      )
    })
    await t.step(8, 'every model request carried the harness\'s dummy key in x-api-key; none carried a bearer token', async () => {
      const bad = unexpectedAuth(server)
      assert(bad.length === 0, `requests with other credentials: ${bad.join(', ')}`)
      return `${server.messages().length} requests`
    })
    t.info(9, `endpoints the client called on the stand-in: ${server.paths().join(', ') || 'none'}`)
    t.info(10, `other hosts the client tried to reach (all refused by the stand-in): ${server.blocked().join(', ') || 'none'}`)
  })
}

async function scenarioE() {
  await scenario('E', 'many one-glyph Buttons (probe band, fullscreen): keys, clicks and presses that change the session', { pluginDir: PROBE_MOD, fullscreen: true }, async (ctx, t) => {
    const { server, session } = ctx
    await t.step(1, 'the probe band draws its eleven one-glyph Buttons', async () => {
      await session.waitForPrompt(30000)
      await session.waitFor('pressed=none', 10000)
      assert(/probe A B ◆ 📁 c: C M N E F K I pressed=none/u.test(probe.text(session)), `band row: "${probe.text(session).trim()}"`)
      return `"${probe.text(session).trim().replace(/\s{2,}/g, ' … ')}"`
    })
    await t.step(2, 'ctrl+x then tab focuses the FIRST Button of the band', async () => {
      await session.keys('ctrl+x', 'tab')
      await probe.waitFocus(session, 'A')
    })
    await t.step(3, 'tab and → move to the next Button; shift+tab and ← to the previous one', async () => {
      await session.key('tab')
      await probe.waitFocus(session, 'B')
      await session.key('right')
      await probe.waitFocus(session, '◆')
      await session.key('shift+tab')
      await probe.waitFocus(session, 'B')
      await session.key('left')
      await probe.waitFocus(session, 'A')
    })
    await t.step(4, 'the ring wraps: shift+tab on the first Button goes to the last, tab on the last to the first', async () => {
      await session.key('shift+tab')
      await probe.waitFocus(session, 'I')
      await session.key('tab')
      await probe.waitFocus(session, 'A')
    })
    const seen = {}
    for (const name of ['down', 'up', 'end', 'home']) {
      await session.key(name)
      await sleep(250)
      await session.settled()
      seen[name] = probe.focus(session)
    }
    t.finding(
      5,
      `from A: ↓ moved the ring to "${seen.down}", then ↑ to "${seen.up}", then End to "${seen.end}", then Home to "${seen.home}" ` +
        '(↓ moves like →, ↑ like ←; End and Home do not move the ring)',
    )
    await t.step(6, 'Enter presses the focused Button, and so does Space; the ring stays on it', async () => {
      await probe.waitFocus(session, 'A')
      await session.key('enter')
      await probe.waitPressed(session, 'A')
      await session.key('space')
      await probe.waitPressed(session, 'AA')
      await probe.waitFocus(session, 'A')
    })
    await t.step(7, 'a Button\'s hotkey ("c") presses it while the band has the keyboard', async () => {
      await session.key('c')
      await probe.waitPressed(session, 'AAC')
    })
    await t.step(8, 'Esc gives the keyboard back to the prompt: the ring is gone and typing lands in the prompt box', async () => {
      await session.key('esc')
      await session.waitUntil(() => probe.focus(session) === '', 5000, 'the ring gone')
      await session.type('q')
      await session.waitUntil(() => session.promptBox() && session.promptBox().text === 'q', 5000, 'the typed "q" in the prompt box')
      await session.key('backspace')
      await session.waitUntil(() => session.promptBox() && session.promptBox().text === '', 5000, 'an empty prompt box')
    })
    await session.keys('ctrl+x', 'tab')
    await probe.waitFocus(session, 'A')
    await session.key('x')
    await sleep(400)
    await session.settled()
    const afterStray = { focus: probe.focus(session), box: session.promptBox() ? session.promptBox().text : '?' }
    t.finding(
      9,
      `a printable key that is no Button's hotkey ("x") while the band has the keyboard: ring now "${afterStray.focus || 'gone'}", ` +
        `prompt box holds "${afterStray.box}" (the band gives the keyboard back and the key is typed)`,
    )
    for (let i = 0; i < afterStray.box.length; i++) await session.key('backspace')
    await session.waitForPrompt()
    await t.step(10, 'a click presses a one-glyph Button: B, ◆, 📁 (two cells wide), A, and C to the right of the emoji', async () => {
      const before = probe.pressed(session)
      const order = [
        ['B', 'B'],
        ['◆', 'D'],
        ['📁', 'P'],
        ['A', 'A'],
        ['C', 'C'],
      ]
      let expected = before
      for (const [glyph, name] of order) {
        await probe.click(session, glyph)
        expected += name
        await probe.waitPressed(session, expected)
      }
      return `pressed=${probe.pressed(session)}; the ring is on "${probe.focus(session)}" (a click also gives the band the keyboard)`
    })
    {
      // Two clicks on one Button: close together, then well apart.
      const twice = async gapMs => {
        const before = probe.pressed(session).length
        const hit = session.find('A', { row: probe.row(session) })
        await session.click(hit.col, hit.row)
        await sleep(gapMs)
        await session.click(hit.col, hit.row, { allowDoubleClick: true })
        await sleep(900)
        await session.settled()
        return probe.pressed(session).length - before
      }
      const close = await twice(150)
      await sleep(900)
      const apart = await twice(900)
      t.finding(
        '10b',
        `two clicks on the same Button about 0.25 s apart pressed it ${close} time(s); about 1 s apart, ${apart} times ` +
          '(a double click is one press: a test, or a person, who means two presses has to leave half a second between them)',
      )
    }
    let facts
    await t.step(11, 'the facts Button reads the session from inside the mod', async () => {
      await probe.click(session, 'I')
      const answer = await probe.waitAnswer(session, 'I')
      assert(answer.ok, `the facts press threw: ${answer.text}`)
      facts = JSON.parse(answer.text)
    })
    {
      const rows = facts.rows.filter(row => /model|effort|tui|fullscreen/i.test(row))
      t.info(
        12,
        `inside the mod: $.session.model()="${facts.model}", surfaces=${JSON.stringify(facts.surfaces)}, viewport.isFullscreen=${facts.isFullscreen}, ` +
          `SwitchModel tool ${facts.hasSwitchModelTool ? 'present' : 'ABSENT'}, /model ${facts.hasModelCommand ? 'present' : 'absent'}, ` +
          `/effort ${facts.hasEffortCommand ? 'present' : 'absent'}, /compact ${facts.hasCompactCommand ? 'present' : 'absent'}; ` +
          `tools: ${facts.tools.join(' ')}`,
      )
      t.info(13, `$.config.list() rows that name model, effort or the screen: ${rows.join(' | ') || 'none'} (of ${facts.rows.length} rows)`)
    }
    await session.key('esc')
    let first
    await t.step(14, 'a turn completes with the probe band loaded', async () => {
      first = await turn(ctx, 'hi')
      return `model ${first.model}, effort ${first.effort}`
    })

    // M and E: the SwitchModel tool route
    for (const [n, glyph, what] of [
      [15, 'M', 'model "sonnet"'],
      [16, 'E', 'effort "high"'],
    ]) {
      await probe.click(session, glyph)
      const answer = await probe.waitAnswer(session, glyph)
      if (!answer.ok && /no tool named "SwitchModel"/.test(answer.text)) {
        t.finding(n, `press ${glyph} ($.tool.call SwitchModel, ${what}): NOT AVAILABLE in this session: ${answer.text.replace(/^threw /, '')}`)
      } else {
        t.finding(n, `press ${glyph} ($.tool.call SwitchModel, ${what}) answered: ${answer.ok ? 'ok' : 'threw'} ${answer.text.slice(0, 200)} (model now ${answer.model})`)
      }
    }
    await session.key('esc')

    // N: /model through $.command.run
    await t.step(17, 'press N ($.command.run /model sonnet): the next request names a sonnet model', async () => {
      await probe.click(session, 'N')
      const first = await session.waitUntil(
        () => (session.has('Switch model?') ? 'asked' : probe.answer(session, 'N') ? 'answered' : null),
        15000,
        'the engine to act on the press of N',
      )
      if (first === 'asked') await session.key('enter')
      const answer = await probe.waitAnswer(session, 'N')
      assert(answer.ok, `the press threw: ${answer.text}`)
      await session.key('esc')
      const request = await turn(ctx, 'after-N')
      assert(/sonnet/i.test(request.model), `the request after the press named ${request.model}`)
      return (
        `${first === 'asked' ? 'the engine asked "Switch model?" and Enter confirmed; ' : 'no question asked; '}` +
        `$.session.model() then "${answer.model}"; request named ${request.model}`
      )
    })

    // F: /effort through $.command.run
    await t.step(18, 'press F ($.command.run /effort high): the next request carries effort "high"', async () => {
      await probe.click(session, 'F')
      const answer = await probe.waitAnswer(session, 'F')
      assert(answer.ok, `the press threw: ${answer.text}`)
      await session.key('esc')
      const request = await turn(ctx, 'after-F')
      assert(request.effort === 'high', `the request after the press carried effort ${JSON.stringify(request.effort)}`)
      return `was ${JSON.stringify(first.effort)}, now "high"; answer ${answer.text.slice(0, 90)}`
    })

    // K: $.session.compact
    await t.step(19, 'press K ($.session.compact): the server receives a compaction request', async () => {
      const from = server.requests.length
      await probe.click(session, 'K')
      const compaction = await server.waitFor(r => r.isCompaction, 30000, from)
      const answer = await probe.waitAnswer(session, 'K', 30000)
      assert(answer.ok, `the press threw: ${answer.text}`)
      await session.key('esc')
      const request = await turn(ctx, 'after-K')
      assert(request.carriesSummary, 'the request after the press did not carry the stand-in summary')
      return `compaction request named ${compaction.model} with ${compaction.messageCount} messages; the next turn carried the summary and, of the earlier replies, only ${request.carriedReplies.join(', ') || 'none'}`
    })
    await t.step(20, 'every model request carried the harness\'s dummy key in x-api-key; none carried a bearer token', async () => {
      const bad = unexpectedAuth(server)
      assert(bad.length === 0, `requests with other credentials: ${bad.join(', ')}`)
      return `${server.messages().length} requests`
    })
  })
}

main({ A: scenarioA, B: scenarioB, C: scenarioC, D: scenarioD, E: scenarioE })
