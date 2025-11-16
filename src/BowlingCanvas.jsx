import { useEffect, useRef } from 'react'
import { getLaneMetrics, updateWorld } from './physics'

const metrics = getLaneMetrics()

const theme = {
  backdrop: ['#f7f1ff', '#ffeef3'],
  lane: '#ffe0a8',
  gutter: '#f2b6ff',
  marker: '#ff62ae',
  ball: '#6a5bff',
  ballGlow: 'rgba(106, 91, 255, 0.35)',
  pinBody: '#ffffff',
  pinStripe: '#ff708b',
  pinShadow: 'rgba(0,0,0,0.12)',
  trail: 'rgba(106, 91, 255, 0.25)'
}

const lerp = (a, b, t) => a + (b - a) * t

const drawLane = (ctx) => {
  ctx.clearRect(0, 0, metrics.width, metrics.height)
  const gradient = ctx.createLinearGradient(0, 0, metrics.width, metrics.height)
  gradient.addColorStop(0, theme.backdrop[0])
  gradient.addColorStop(1, theme.backdrop[1])
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, metrics.width, metrics.height)
  ctx.fillStyle = theme.gutter
  ctx.fillRect(0, 120, metrics.left - 36, metrics.height - 240)
  ctx.fillRect(metrics.right + 36, 120, metrics.left - 36, metrics.height - 240)
  ctx.fillStyle = theme.lane
  ctx.fillRect(metrics.left - 18, 110, metrics.right - metrics.left + 36, metrics.height - 220)
  ctx.fillStyle = theme.marker
  const stripeCount = 6
  for (let i = 0; i < stripeCount; i += 1) {
    const y = lerp(140, metrics.height - 180, i / (stripeCount - 1))
    ctx.globalAlpha = 0.08
    ctx.fillRect(metrics.left + 30, y, metrics.right - metrics.left - 60, 8)
  }
  ctx.globalAlpha = 1
}

const drawBall = (ctx, ball, attached) => {
  const radius = ball.radius
  ctx.save()
  const glow = ctx.createRadialGradient(ball.x, ball.y, radius * 0.4, ball.x, ball.y, radius * 1.5)
  glow.addColorStop(0, theme.ballGlow)
  glow.addColorStop(1, 'rgba(106, 91, 255, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(ball.x, ball.y, radius * (attached ? 1.35 : 1.15), 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = theme.ball
  ctx.beginPath()
  ctx.arc(ball.x, ball.y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#2d1f7d'
  ctx.beginPath()
  ctx.arc(ball.x - radius * 0.3, ball.y - radius * 0.25, radius * 0.18, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(ball.x + radius * 0.15, ball.y - radius * 0.35, radius * 0.13, 0, Math.PI * 2)
  ctx.fill()
}

const drawPins = (ctx, pins) => {
  pins.forEach(pin => {
    ctx.save()
    ctx.translate(pin.x, pin.y)
    ctx.rotate(pin.angle)
    const shadow = ctx.createRadialGradient(0, pin.radius * 1.1, 2, 0, pin.radius * 1.1, pin.radius * 0.9)
    shadow.addColorStop(0, theme.pinShadow)
    shadow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = shadow
    ctx.beginPath()
    ctx.ellipse(0, pin.radius * 1.1, pin.radius * 1.2, pin.radius * 0.4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = theme.pinBody
    ctx.beginPath()
    ctx.ellipse(0, 0, pin.radius * 0.92, pin.radius * 1.35, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = theme.pinStripe
    ctx.beginPath()
    ctx.ellipse(0, -pin.radius * 0.2, pin.radius * 0.9, pin.radius * 0.25, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  })
}

const drawTrail = (ctx, ball) => {
  if (!ball.trail.length) return
  ctx.save()
  ctx.fillStyle = theme.trail
  ball.trail.forEach((point, index) => {
    const size = lerp(2, 10, index / ball.trail.length)
    ctx.globalAlpha = index / ball.trail.length
    ctx.beginPath()
    ctx.arc(point.x, point.y, size, 0, Math.PI * 2)
    ctx.fill()
  })
  ctx.restore()
}

const drawOverlay = (ctx, { phase, handPresent, currentPlayer, currentRoll, laneBias, gameOver, showPrompts }) => {
  ctx.save()
  ctx.font = '700 32px "Baloo 2"'
  ctx.fillStyle = '#2b1f4f'
  ctx.textAlign = 'center'
  let text = ''
  if (gameOver) text = 'Game over!'
  else if (showPrompts) {
    if (phase === 'calibrating') text = 'Show your hand to the camera'
    else if (phase === 'ready') text = 'Hold your palm open to grab the ball'
    else if (phase === 'holding') text = 'Point one finger to throw'
    else if (phase === 'rolling') text = 'Rolling...'
    else if (phase === 'result' && handPresent) text = 'Great throw! Grab the next ball'
  }
  if (text) ctx.fillText(text, metrics.width / 2, metrics.height - 42)
  ctx.font = '600 24px "Baloo 2"'
  ctx.fillStyle = '#51437a'
  if (showPrompts && currentPlayer) ctx.fillText(`${currentPlayer} • Roll ${currentRoll}/${MAX_ROLLS_DISPLAY}`, metrics.width / 2, 56)
  if (showPrompts && laneBias && !gameOver && laneBias.label !== 'Neutral') {
    ctx.font = '600 20px "Baloo 2"'
    ctx.fillText(`Lane drift: ${laneBias.label}`, metrics.width / 2, 88)
  }
  ctx.restore()
}

const MAX_ROLLS_DISPLAY = 5

export default function BowlingCanvas({ world, phase, handPresent, ballAttached, onKnock, onFinished, currentPlayer, currentRoll, laneBias, gameOver, showPrompts }) {
  const canvasRef = useRef(null)
  const finishedRef = useRef(false)
  const ratioRef = useRef(window.devicePixelRatio || 1)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const ratio = ratioRef.current
    canvas.width = metrics.width * ratio
    canvas.height = metrics.height * ratio
    canvas.style.width = `${metrics.width}px`
    canvas.style.height = `${metrics.height}px`
    let running = true
    let frameId
    let lastTime = performance.now()
    const loop = () => {
      if (!running) return
      const now = performance.now()
      const dt = Math.min((now - lastTime) / 1000, 0.032)
      lastTime = now
      const result = updateWorld(world, dt)
      if (result.knocked.length) onKnock(result.knocked)
      if (result.finished) {
        if (!finishedRef.current) {
          finishedRef.current = true
          onFinished()
        }
      } else {
        finishedRef.current = false
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      drawLane(ctx)
      drawTrail(ctx, world.ball)
      drawPins(ctx, world.pins)
      drawBall(ctx, world.ball, ballAttached)
      drawOverlay(ctx, { phase, handPresent, currentPlayer, currentRoll, laneBias, gameOver, showPrompts })
      frameId = requestAnimationFrame(loop)
    }
    loop()
    return () => {
      running = false
      cancelAnimationFrame(frameId)
    }
  }, [world, phase, handPresent, ballAttached, onKnock, onFinished])

  return <canvas ref={canvasRef} className="bowling-canvas" />
}
