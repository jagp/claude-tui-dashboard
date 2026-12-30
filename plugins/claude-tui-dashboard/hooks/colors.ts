// The engine's color strings as the props a `Text` takes.
//   ""                               no color
//   dim                              dimColor
//   red green yellow magenta cyan    that raw color name
//   256:N                            the hex of xterm color N
//   anything else                    no color

const NAMED: readonly string[] = ['red', 'green', 'yellow', 'magenta', 'cyan']

// xterm colors 0-15, the values xterm itself ships.
const BASE: readonly string[] = [
  '#000000',
  '#800000',
  '#008000',
  '#808000',
  '#000080',
  '#800080',
  '#008080',
  '#c0c0c0',
  '#808080',
  '#ff0000',
  '#00ff00',
  '#ffff00',
  '#0000ff',
  '#ff00ff',
  '#00ffff',
  '#ffffff',
]

// 16-231: a 6x6x6 cube with these levels on each of red, green and blue.
const CUBE: readonly number[] = [0, 95, 135, 175, 215, 255]

const hex2 = (level: number): string => level.toString(16).padStart(2, '0')

/** The hex string of xterm 256-color `index`, or null when it names none. */
export const xtermHex = (index: number): string | null => {
  if (!Number.isInteger(index) || index < 0 || index > 255) {
    return null
  }

  if (index < 16) {
    return BASE[index] ?? null
  }

  if (index < 232) {
    const cube = index - 16
    const red = CUBE[Math.floor(cube / 36)] ?? 0
    const green = CUBE[Math.floor(cube / 6) % 6] ?? 0
    const blue = CUBE[cube % 6] ?? 0

    return `#${hex2(red)}${hex2(green)}${hex2(blue)}`
  }

  // 232-255: a grey ramp.
  const grey = hex2(8 + 10 * (index - 232))

  return `#${grey}${grey}${grey}`
}

export type Paint = { color?: string; dimColor?: true }

export const paint = (color: string): Paint => {
  if (color === 'dim') {
    return { dimColor: true }
  }

  if (NAMED.includes(color)) {
    return { color }
  }

  const indexed = /^256:([0-9]{1,3})$/.exec(String(color))

  if (indexed !== null) {
    const hex = xtermHex(Number(indexed[1]))

    return hex === null ? {} : { color: hex }
  }

  return {}
}
