const LANE_WIDTH = 960
const LANE_HEIGHT = 600
const LANE_LEFT = (LANE_WIDTH - 420) / 2
const LANE_RIGHT = LANE_LEFT + 420
const BALL_RADIUS = 30
const PIN_RADIUS = 24
const BALL_BASE_Y = LANE_HEIGHT - 90
const BALL_MIN_Y = LANE_HEIGHT - 220
const GRAVITY = 980
const PIN_DAMPING = 0.92
const BALL_DAMPING = 0.985

const pinLayout = () => {
  const rows = [1, 2, 3, 4]
  const spacingX = 70
  const spacingY = 70
  const pins = []
  let id = 1
  rows.forEach((count, rowIndex) => {
    const rowY = 160 + rowIndex * spacingY
    const rowWidth = (count - 1) * spacingX
    for (let i = 0; i < count; i += 1) {
      const offset = i * spacingX - rowWidth / 2
      pins.push({
        id,
        x: (LANE_LEFT + LANE_RIGHT) / 2 + offset,
        y: rowY,
        radius: PIN_RADIUS,
        vx: 0,
        vy: 0,
        angle: 0,
        angularVelocity: 0,
        fallen: false,
        fallTime: 0
      })
      id += 1
    }
  })
  return pins
}

const createBall = () => ({
  x: (LANE_LEFT + LANE_RIGHT) / 2,
  y: BALL_BASE_Y,
  radius: BALL_RADIUS,
  vx: 0,
  vy: 0,
  spin: 0,
  curve: 0,
  rolling: false,
  released: false,
  trail: []
})

export const createWorld = () => ({
  width: LANE_WIDTH,
  height: LANE_HEIGHT,
  pins: pinLayout(),
  ball: createBall(),
  finished: false
})

export const resetPins = world => {
  world.pins = pinLayout()
}

export const resetBall = world => {
  const ball = world.ball
  ball.x = (LANE_LEFT + LANE_RIGHT) / 2
  ball.y = BALL_BASE_Y
  ball.vx = 0
  ball.vy = 0
  ball.spin = 0
  ball.curve = 0
  ball.rolling = false
  ball.released = false
  world.finished = false
  ball.trail = []
}

export const attachBall = (world, x, y) => {
  const ball = world.ball
  const clampedX = Math.min(Math.max(x, LANE_LEFT + BALL_RADIUS), LANE_RIGHT - BALL_RADIUS)
  const clampedY = Math.min(Math.max(y, BALL_MIN_Y), BALL_BASE_Y)
  ball.x = clampedX
  ball.y = clampedY
  ball.vx = 0
  ball.vy = 0
  ball.rolling = false
  ball.released = false
}

export const launchBall = (world, { speed, curve, spin }) => {
  const ball = world.ball
  ball.vy = -speed * 780
  ball.vx = curve * 420
  ball.spin = spin
  ball.curve = curve
  ball.rolling = true
  ball.released = true
  world.finished = false
}

const updateBallTrail = ball => {
  ball.trail.push({ x: ball.x, y: ball.y })
  if (ball.trail.length > 20) ball.trail.shift()
}

const updateBallMotion = (ball, dt) => {
  if (!ball.rolling) return
  ball.vx += ball.curve * dt * 90
  ball.vx += ball.spin * dt * 140
  ball.x += ball.vx * dt
  ball.y += ball.vy * dt
  ball.vx *= BALL_DAMPING ** (dt * 60)
  ball.vy *= BALL_DAMPING ** (dt * 60)
  if (ball.y < 120 || Math.abs(ball.vy) < 35) {
    ball.rolling = false
  }
  if (ball.x < LANE_LEFT + BALL_RADIUS || ball.x > LANE_RIGHT - BALL_RADIUS) {
    ball.rolling = false
  }
}

const applyPinMotion = (pin, dt) => {
  if (!pin.fallen) return
  pin.vy += GRAVITY * dt
  pin.x += pin.vx * dt
  pin.y += pin.vy * dt
  pin.vx *= PIN_DAMPING
  pin.vy *= PIN_DAMPING
  pin.angularVelocity *= PIN_DAMPING
  pin.angle += pin.angularVelocity * dt
  pin.fallTime += dt
  if (pin.y > LANE_HEIGHT + 120) {
    pin.vx = 0
    pin.vy = 0
  }
}

const topplePin = (pin, { vx, vy, angularVelocity }) => {
  if (pin.fallen) return false
  pin.fallen = true
  pin.vx = vx
  pin.vy = vy
  pin.angularVelocity = angularVelocity ?? (Math.random() - 0.5) * 6
  pin.fallTime = 0
  return true
}

const collideBallWithPin = (ball, pin) => {
  const dx = pin.x - ball.x
  const dy = pin.y - ball.y
  const distance = Math.hypot(dx, dy)
  if (distance === 0) return null
  if (distance > ball.radius + pin.radius) return null
  const impactStrength = Math.min(Math.max(ball.vy * -0.02 + Math.abs(ball.vx) * 0.01, 6), 14)
  topplePin(pin, {
    vx: dx * impactStrength,
    vy: dy * impactStrength - 240,
    angularVelocity: (Math.random() - 0.5) * 6
  })
  ball.vx -= dx * 0.04
  ball.vy -= dy * 0.04
  return pin.id
}

const cascadeFromPins = (pins, fallenIds) => {
  if (!fallenIds.length) return []
  const idToPin = new Map(pins.map(pin => [pin.id, pin]))
  const queue = [...fallenIds]
  const cascaded = []
  const considered = new Set(queue)

  while (queue.length) {
    const id = queue.shift()
    const source = idToPin.get(id)
    if (!source) continue
    const sourceSpeed = Math.hypot(source.vx, source.vy)
    pins.forEach(target => {
      if (target.fallen || target.id === id) return
      const dx = target.x - source.x
      const dy = target.y - source.y
      const distance = Math.hypot(dx, dy)
      if (distance > target.radius * 2.4) return
      if (sourceSpeed < 8) return
      const normX = dx / (distance || 1)
      const normY = dy / (distance || 1)
      const carry = Math.max(sourceSpeed * 0.35, 10)
      const vx = source.vx * 0.3 + normX * (carry + 40)
      const vy = source.vy * 0.3 + normY * (carry + 40) - 210
      if (topplePin(target, { vx, vy, angularVelocity: (Math.random() - 0.5) * 5 })) {
        cascaded.push(target.id)
        if (!considered.has(target.id)) {
          considered.add(target.id)
          queue.push(target.id)
        }
      }
    })
  }

  return cascaded
}

export const updateWorld = (world, dt) => {
  const ball = world.ball
  const knocked = []
  if (ball.released) updateBallTrail(ball)
  updateBallMotion(ball, dt)
  const newlyFallen = []
  world.pins.forEach(pin => {
    if (!pin.fallen && ball.rolling) {
      const result = collideBallWithPin(ball, pin)
      if (result) {
        knocked.push(result)
        newlyFallen.push(result)
      }
    }
    applyPinMotion(pin, dt)
  })
  if (newlyFallen.length) {
    const cascaded = cascadeFromPins(world.pins, newlyFallen)
    if (cascaded.length) knocked.push(...cascaded)
  }
  if (ball.released && !ball.rolling && !world.finished) {
    world.finished = true
  }
  return { knocked, finished: world.finished }
}

export const getLaneMetrics = () => ({
  width: LANE_WIDTH,
  height: LANE_HEIGHT,
  left: LANE_LEFT,
  right: LANE_RIGHT,
  ballRadius: BALL_RADIUS,
  pinRadius: PIN_RADIUS,
  ballBaseY: BALL_BASE_Y,
  ballMinY: BALL_MIN_Y
})
