// THROWAWAY SPIKE. A surface module: a spinner that turns on the surface's own
// frame clock, with no hook round trip. Drawn by `<Client module="./spin-client.tsx">`.
import type { ClientModule } from 'claude-code'

const FRAMES = ['◐', '◓', '◑', '◒']

const Spin: ClientModule<{ everyMs: number }, { tick: number }> = (props, surface) => {
  const { Text } = surface.elements

  if (surface.state === undefined) {
    let tick = 0

    surface.every(props.everyMs, () => {
      tick += 1
      surface.setState({ tick })
    })
    surface.setState({ tick: 0 })
  }

  const tick = surface.state?.tick ?? 0

  return <Text>{`client ${FRAMES[tick % FRAMES.length]} tick=${tick}`}</Text>
}

export default Spin
