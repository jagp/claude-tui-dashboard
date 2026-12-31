// THROWAWAY SPIKE. The smallest shader file, after the example in the types.
import { picture, shader, sin, time, vec3, vec4 } from 'claude-code/shader'

const sky = picture(p => {
  const glow = 0.2 + 0.1 * sin(time + p.uv.x * 6)

  return vec4(vec3(0.3, 0.5, 1) * glow, glow)
})

export default shader({ fps: 30, passes: [sky] })
