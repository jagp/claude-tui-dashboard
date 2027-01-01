// A sample of what `node statusline/statusline.js --layout` prints, written by
// hand from the build spec: the tests draw and press it. To lay it out again
// with the real engine, replace the object after `=` with the engine's one
// line of JSON and keep the annotation. The tests ask it only for the marks
// the shipped bar always has: badge:0 (model), badge:1 (effort), gauge:0
// (compact), session:0 (copy) and cwd:0 (the folder).
import type { BarLayout } from '../types'

export const SAMPLE_LAYOUT: BarLayout = {
  v: 1,
  platform: 'windows',
  ignored: '',
  choices: {
    model: ['haiku', 'sonnet', 'opus', 'fable', 'default'],
    effort: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  rows: [
    {
      items: [
        {
          kind: 'widget',
          id: 'badge',
          state: 'ok',
          tooltip: 'model+Fable+5+effort+high+v2.1.358',
          parts: [
            { text: '🏆', color: '', action: 'claudectl://model/pick' },
            { text: '●', color: 'yellow', action: 'claudectl://effort/pick' },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'gauge',
          state: 'ok',
          tooltip: 'ctx+84600/200000+used+42%',
          parts: [
            { text: '▅', color: 'green', action: 'claudectl://compact/' },
            { text: ' ', color: '', action: '' },
            { text: ' 42%', color: 'green', action: 'claudectl://compact/' },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'trap',
          state: 'hidden',
          tooltip: '',
          parts: [{ text: ' ', color: '', action: '' }],
        },
        { kind: 'sep', text: ' │ ' },
        {
          kind: 'widget',
          id: 'window-5h',
          state: 'ok',
          tooltip: '5h+23%+resets+14:30+remaining+77%',
          parts: [
            { text: '5h ', color: '', action: '' },
            { text: ' 77%', color: 'green', action: '' },
            { text: '14:30', color: 'dim', action: '' },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'window-7d',
          state: 'placeholder',
          tooltip: '',
          parts: [{ text: '◐      ', color: 'dim', action: '' }],
        },
        { kind: 'sep', text: ' │ ' },
        {
          kind: 'widget',
          id: 'tokens',
          state: 'ok',
          tooltip: 'in+1200000+out+34567+total+1234567',
          parts: [
            { text: 'Σ ', color: '', action: '' },
            { text: '1,234,567', color: '', action: '' },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'cost',
          state: 'ok',
          tooltip: 'estimated+$1.23',
          parts: [{ text: '$1.23   ', color: '', action: '' }],
        },
        { kind: 'sep', text: ' │ ' },
        {
          kind: 'widget',
          id: 'session',
          state: 'ok',
          tooltip: 'session+0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9+click+copies+id',
          parts: [
            {
              text: '0a1b2c3d my-proj      ',
              color: '256:75',
              action: 'claudectl://copy/0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9',
            },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'churn',
          state: 'ok',
          tooltip: 'lines+added+12+removed+3',
          parts: [
            { text: '+', color: 'green', action: '' },
            { text: '12   ', color: 'green', action: '' },
            { text: '-', color: 'red', action: '' },
            { text: '3     ', color: 'red', action: '' },
          ],
        },
      ],
    },
    {
      items: [
        {
          kind: 'widget',
          id: 'vim',
          state: 'ok',
          tooltip: '',
          parts: [{ text: '      ', color: '', action: '' }],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'thinking',
          state: 'ok',
          tooltip: '',
          parts: [{ text: '  ', color: '', action: '' }],
        },
        { kind: 'sep', text: ' │ ' },
        {
          kind: 'widget',
          id: 'branch',
          state: 'ok',
          tooltip: '',
          parts: [
            { text: '⑂ ', color: '', action: 'claudectl://open/C:/Users/dev/My%20Proj' },
            {
              text: 'f/buttons-v0                  ',
              color: 'cyan',
              action: 'claudectl://open/C:/Users/dev/My%20Proj',
            },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'git',
          state: 'ok',
          tooltip: 'git+clean',
          parts: [{ text: '✔', color: 'green', action: '' }],
        },
        { kind: 'sep', text: ' │ ' },
        {
          kind: 'widget',
          id: 'pr',
          state: 'ok',
          tooltip: '',
          parts: [
            { text: '🔗 PR #', color: 'magenta', action: 'https://github.com/acme/app/pull/7' },
            { text: '7     ', color: 'magenta', action: 'https://github.com/acme/app/pull/7' },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'ci',
          state: 'ok',
          tooltip: '',
          parts: [
            { text: '🚦 ', color: '', action: 'https://github.com/acme/app/pull/7/checks' },
            { text: '3/3   ', color: 'green', action: 'https://github.com/acme/app/pull/7/checks' },
          ],
        },
        { kind: 'sep', text: ' │ ' },
        {
          kind: 'widget',
          id: 'cwd',
          state: 'ok',
          tooltip: '',
          parts: [{ text: '📁', color: '', action: 'claudectl://open/C:/Users/dev/My%20Proj' }],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'spawn',
          state: 'ok',
          tooltip: 'new+session+here',
          parts: [{ text: '✚', color: 'cyan', action: 'claudectl://spawn/C:/Users/dev/My%20Proj' }],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'logs',
          state: 'ok',
          tooltip: '',
          parts: [
            { text: '[📒]', color: '', action: 'claudectl://open/C:/Users/dev/.claude/projects/p' },
          ],
        },
        { kind: 'sep', text: ' ' },
        {
          kind: 'widget',
          id: 'stale',
          state: 'ok',
          tooltip: 'rendered+10:15:30',
          parts: [{ text: '10:15', color: 'dim', action: '' }],
        },
      ],
    },
  ],
}
