import { useEffect, useMemo, useRef, useState } from 'react'
import useHandTracking from './useHandTracking'
import BowlingCanvas from './BowlingCanvas.jsx'
import { attachBall, createWorld, getLaneMetrics, launchBall, resetBall, resetPins } from './physics.js'

const metrics = getLaneMetrics()
const MAX_ROLLS = 5

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

const createRollState = () => ({
  pinsDown: new Set(),
  lastKnock: []
})

const buildPlayers = names =>
  names.map(name => ({
    name: name.trim() || 'Player',
    rolls: [],
    total: 0
  }))

const pickLaneBias = () => {
  const options = [
    { label: 'Neutral', value: 0 },
    { label: 'Slight Left', value: -0.08 },
    { label: 'Slight Right', value: 0.08 },
    { label: 'Strong Left', value: -0.16 },
    { label: 'Strong Right', value: 0.16 }
  ]
  const choice = options[Math.floor(Math.random() * options.length)]
  return choice
}

const getNextPlayerIndex = (list, current) => {
  if (list.length <= 1) return current
  for (let step = 1; step <= list.length; step += 1) {
    const index = (current + step) % list.length
    if (list[index].rolls.length < MAX_ROLLS) return index
  }
  return current
}

const determineWinnerMessage = players => {
  if (!players.length) return 'No score yet'
  if (players.length === 1) return `${players[0].name} scored ${players[0].total}`
  const sorted = [...players].sort((a, b) => b.total - a.total)
  if (sorted[0].total === sorted[1].total) return `It's a tie at ${sorted[0].total}`
  return `${sorted[0].name} wins with ${sorted[0].total}`
}

export default function App() {
  const { videoRef, status, hand } = useHandTracking()
  const worldRef = useRef(createWorld())
  const rollRef = useRef(createRollState())
  const audioRef = useRef({ context: null, roll: null })
  const gesturesRef = useRef({ twoFinger: false, thumbsUp: false })
  const lastIndexPointRef = useRef(false)
  const lastPalmOpenRef = useRef(false)

  const [phase, setPhase] = useState('calibrating')
  const [hud, setHud] = useState('Welcome to Gesture Bowl')
  const [ballAttached, setBallAttached] = useState(false)
  const [celebration, setCelebration] = useState(null)
  const [players, setPlayers] = useState([])
  const [currentPlayerIndex, setCurrentPlayerIndex] = useState(0)
  const [globalRolls, setGlobalRolls] = useState(0)
  const [laneBias, setLaneBias] = useState({ label: 'Neutral', value: 0 })
  const [setup, setSetup] = useState({ mode: 'solo', player1: '', player2: '' })
  const [preGame, setPreGame] = useState(true)
  const [gameOver, setGameOver] = useState(false)

  const thresholds = useMemo(
    () => ({
      holdPalm: 0.7,
      indexVelocity: 60,
      curveScale: 0.0016,
      spinScale: 0.1,
      minSpeed: 0.35,
      maxSpeed: 1.15
    }),
    []
  )

  const currentPlayer = players[currentPlayerIndex]
  const currentRoll = currentPlayer ? currentPlayer.rolls.length + 1 : 1
  const totalRollsTarget = players.length * MAX_ROLLS

  const resetPlayfield = () => {
    resetPins(worldRef.current)
    resetBall(worldRef.current)
    rollRef.current = createRollState()
    setBallAttached(false)
    setPhase('ready')
  }

  const startGame = () => {
    const names = setup.mode === 'duo' ? [setup.player1, setup.player2].filter(Boolean) : [setup.player1]
    const parsed = buildPlayers(names.length ? names : ['Player 1'])
    setPlayers(parsed)
    setCurrentPlayerIndex(0)
    setGlobalRolls(0)
    setLaneBias(pickLaneBias())
    lastIndexPointRef.current = false
    lastPalmOpenRef.current = true
    setGameOver(false)
    setPreGame(false)
    setHud(`${parsed[0].name}, hold your palm open to grab the ball`)
    setCelebration(null)
    resetPlayfield()
  }

  const ensureAudio = () => {
    if (typeof window === 'undefined') return null
    if (!audioRef.current.context) {
      const Context = window.AudioContext || window.webkitAudioContext
      if (!Context) return null
      audioRef.current.context = new Context()
    }
    if (audioRef.current.context.state === 'suspended') audioRef.current.context.resume()
    return audioRef.current.context
  }

  const startRollSound = () => {
    const context = ensureAudio()
    if (!context) return
    stopRollSound()
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(160, context.currentTime)
    oscillator.frequency.linearRampToValueAtTime(120, context.currentTime + 2)
    gain.gain.setValueAtTime(0.0001, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.2)
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 2.4)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start()
    audioRef.current.roll = { oscillator, gain }
  }

  const stopRollSound = () => {
    const current = audioRef.current.roll
    if (!current) return
    const { oscillator, gain } = current
    try {
      const context = ensureAudio()
      const endTime = context ? context.currentTime + 0.1 : undefined
      if (gain && endTime) gain.gain.exponentialRampToValueAtTime(0.0001, endTime)
      oscillator.stop(endTime)
    } catch (error) {
      oscillator.stop()
    }
    audioRef.current.roll = null
  }

  const playCelebrationTone = variant => {
    const context = ensureAudio()
    if (!context) return
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.connect(gain)
    gain.connect(context.destination)
    const now = context.currentTime
    if (variant === 'strike') {
      oscillator.type = 'triangle'
      oscillator.frequency.setValueAtTime(320, now)
      oscillator.frequency.setValueAtTime(480, now + 0.08)
      oscillator.frequency.setValueAtTime(640, now + 0.16)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.exponentialRampToValueAtTime(0.18, now + 0.08)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6)
    } else if (variant === 'spare') {
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(260, now)
      oscillator.frequency.linearRampToValueAtTime(420, now + 0.4)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.exponentialRampToValueAtTime(0.14, now + 0.1)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7)
    } else if (variant === 'split') {
      oscillator.type = 'sawtooth'
      oscillator.frequency.setValueAtTime(180, now)
      oscillator.frequency.linearRampToValueAtTime(120, now + 0.5)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.08)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5)
    } else {
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(220, now)
      oscillator.frequency.linearRampToValueAtTime(280, now + 0.3)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.1)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4)
    }
    oscillator.start(now)
    oscillator.stop(now + 1)
  }

  useEffect(() => {
    if (preGame || gameOver || !players.length) return
    if (!hand.present) {
      setPhase('calibrating')
      setHud(status === 'permission-denied' ? 'Camera permission required' : status === 'error' ? 'Unable to start hand tracking' : 'Show your hand to the camera')
      setBallAttached(false)
      lastIndexPointRef.current = false
      return
    }
    if (phase === 'rolling') return
    const palmTransition = hand.palmOpen && !lastPalmOpenRef.current
    const canGrab = palmTransition && hand.confidence > thresholds.holdPalm
    if (canGrab) {
      attachBall(worldRef.current, hand.position.x * metrics.width, hand.position.y * metrics.height)
      if (!ballAttached) setHud(`${currentPlayer.name}, point your index finger to throw`)
      setBallAttached(true)
      if (phase !== 'holding') setPhase('holding')
    } else if (!ballAttached && phase === 'ready') {
      setHud(`${currentPlayer.name}, hold your palm open to grab the ball`)
    }
    lastPalmOpenRef.current = hand.palmOpen
    if (!hand.indexPoint) lastIndexPointRef.current = false
  }, [hand, phase, status, thresholds, ballAttached, preGame, gameOver, players, currentPlayer])

  useEffect(() => {
    if (preGame || gameOver || !players.length) return
    if (phase !== 'holding' || !ballAttached) return
    const indexTriggered = hand.indexPoint && !lastIndexPointRef.current
    const strongPoint = indexTriggered && (Math.abs(hand.verticalVelocity) > thresholds.indexVelocity || hand.velocity > thresholds.indexVelocity)
    if (!strongPoint) return
    const speed = clamp(Math.abs(hand.verticalVelocity) / 620 || 0, thresholds.minSpeed, thresholds.maxSpeed)
    const baseCurve = clamp(hand.horizontalVelocity * thresholds.curveScale, -0.5, 0.5)
    const influencedCurve = clamp(baseCurve + laneBias.value, -0.8, 0.8)
    const spin = clamp(hand.wristRotation * thresholds.spinScale, -1, 1)
    launchBall(worldRef.current, { speed, curve: influencedCurve, spin })
    setPhase('rolling')
    setHud('Rolling...')
    setBallAttached(false)
    startRollSound()
    lastIndexPointRef.current = true
  }, [hand, phase, ballAttached, thresholds, laneBias, preGame, gameOver, players.length])

  const handleKnock = knocked => {
    if (!knocked.length) return
    const next = new Set(rollRef.current.pinsDown)
    knocked.forEach(id => next.add(id))
    rollRef.current = { ...rollRef.current, pinsDown: next, lastKnock: knocked }
  }

  const handleFinished = () => {
    stopRollSound()
    if (!players.length) return
    const pinsDownCount = rollRef.current.pinsDown.size
    const scoreGain = pinsDownCount + (pinsDownCount === 10 ? 10 : 0)
    const lastKnock = rollRef.current.lastKnock
    setCelebration(pinsDownCount === 10 ? 'strike' : null)
    playCelebrationTone(pinsDownCount === 10 ? 'strike' : 'normal')

    const updatedPlayers = players.map((player, index) => {
      if (index !== currentPlayerIndex) return player
      const rolls = [...player.rolls, scoreGain]
      const total = rolls.reduce((sum, value) => sum + value, 0)
      return { ...player, rolls, total }
    })
    setPlayers(updatedPlayers)

    const message = pinsDownCount
      ? `${currentPlayer.name} knocked ${pinsDownCount} pins${pinsDownCount === 10 ? ' + bonus!' : '!'}`
      : `${currentPlayer.name} missed the pins`
    setHud(message)

    const nextGlobal = globalRolls + 1
    setGlobalRolls(nextGlobal)
    if (nextGlobal === 3) {
      setLaneBias(pickLaneBias())
    }

    const totalRollsDone = nextGlobal >= totalRollsTarget && totalRollsTarget > 0
    const nextPhase = () => {
      rollRef.current = createRollState()
      resetPins(worldRef.current)
      resetBall(worldRef.current)
    }

    nextPhase()

    if (totalRollsDone) {
      setGameOver(true)
      setPhase('result')
      setHud(determineWinnerMessage(updatedPlayers))
    } else {
      const nextIndex = getNextPlayerIndex(updatedPlayers, currentPlayerIndex)
      setCurrentPlayerIndex(nextIndex)
      setPhase('ready')
      setBallAttached(false)
      const nextPlayer = updatedPlayers[nextIndex]
      if (nextPlayer) setHud(`${nextPlayer.name}, hold your palm open to grab the ball`)
    }

    lastIndexPointRef.current = false
    lastPalmOpenRef.current = true

    setTimeout(() => setCelebration(null), 1600)
  }

  const handleRestart = () => {
    setPreGame(true)
    setPlayers([])
    setHud('Welcome to Gesture Bowl')
    setLaneBias(pickLaneBias())
    setGameOver(false)
    resetPins(worldRef.current)
    resetBall(worldRef.current)
    rollRef.current = createRollState()
    setBallAttached(false)
    setPhase('calibrating')
    setSetup({ mode: 'solo', player1: '', player2: '' })
    lastIndexPointRef.current = false
    lastPalmOpenRef.current = true
  }

  const handleShowScore = () => {
    if (!players.length) return
    const summary = players
      .map(player => `${player.name}: ${player.rolls.join(', ') || '—'} (${player.total})`)
      .join(' • ')
    setHud(summary)
  }

  useEffect(() => {
    if (hand.twoFinger && !gesturesRef.current.twoFinger) {
      if (preGame || gameOver) handleRestart()
    }
    if (hand.thumbsUp && !gesturesRef.current.thumbsUp) {
      if (!preGame && !gameOver) handleShowScore()
    }
    gesturesRef.current = { twoFinger: hand.twoFinger, thumbsUp: hand.thumbsUp }
  }, [hand, preGame, gameOver])

  useEffect(() => () => {
    stopRollSound()
  }, [])

  const indicatorPosition = {
    x: clamp(hand.position.x * metrics.width, metrics.left + 20, metrics.right - 20),
    y: clamp(hand.position.y * metrics.height, metrics.ballMinY, metrics.ballBaseY)
  }

  return (
    <div className="app">
      <main className="layout-container">
        <section className="play-column">
          <div className="lane">
            <BowlingCanvas
              world={worldRef.current}
              phase={phase}
              handPresent={hand.present}
              ballAttached={ballAttached}
              onKnock={handleKnock}
              onFinished={handleFinished}
              currentPlayer={currentPlayer?.name ?? ''}
              currentRoll={currentRoll}
              laneBias={laneBias}
              gameOver={gameOver}
              showPrompts={!preGame && !gameOver}
            />
            <div className={`ball-indicator ${ballAttached ? 'attached' : ''}`} style={{ left: indicatorPosition.x, top: indicatorPosition.y }} />
            <div className={`celebration ${celebration || ''}`}>
              {celebration === 'strike' && <span>Strike!</span>}
            </div>
            {preGame && (
              <div className="setup-card">
                <h2>Start a Game</h2>
                <div className="mode-toggle">
                  <button
                    type="button"
                    className={setup.mode === 'solo' ? 'selected' : ''}
                    onClick={() => setSetup(prev => ({ ...prev, mode: 'solo' }))}
                  >
                    Solo
                  </button>
                  <button
                    type="button"
                    className={setup.mode === 'duo' ? 'selected' : ''}
                    onClick={() => setSetup(prev => ({ ...prev, mode: 'duo' }))}
                  >
                    Versus
                  </button>
                </div>
                <div className="name-fields">
                  <input
                    type="text"
                    placeholder="Player 1 name"
                    value={setup.player1}
                    onChange={event => setSetup(prev => ({ ...prev, player1: event.target.value }))}
                  />
                  {setup.mode === 'duo' && (
                    <input
                      type="text"
                      placeholder="Player 2 name"
                      value={setup.player2}
                      onChange={event => setSetup(prev => ({ ...prev, player2: event.target.value }))}
                    />
                  )}
                </div>
                <button type="button" className="start-button" onClick={startGame}>
                  Let's Bowl
                </button>
              </div>
            )}
            {gameOver && (
              <div className="setup-card result">
                <h2>Game Over</h2>
                <p>{determineWinnerMessage(players)}</p>
                <button type="button" className="start-button" onClick={handleRestart}>
                  New Game
                </button>
              </div>
            )}
          </div>
          {!preGame && !gameOver && (
            <div className="controls">
              <button type="button" onClick={handleRestart}>New Game</button>
              <button type="button" onClick={handleShowScore}>Show Scores</button>
            </div>
          )}
        </section>
        <aside className="info-column">
          <header className={`hud ${gameOver ? 'winner' : ''}`}>
            <h1>Gesture Bowl</h1>
            <p>{hud}</p>
            {players.length > 0 && (
              <div className="scoreboard">
                {players.map((player, index) => (
                  <div key={player.name} className={`score-card ${index === currentPlayerIndex && !gameOver ? 'active' : ''}`}>
                    <span className="player-name">{player.name}</span>
                    <span className="player-total">{player.total}</span>
                    <div className="player-rolls">
                      {Array.from({ length: MAX_ROLLS }, (_, rollIndex) => (
                        <span key={rollIndex} className={`roll-chip ${player.rolls[rollIndex] !== undefined ? 'filled' : ''}`}>
                          {player.rolls[rollIndex] ?? '—'}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!preGame && !gameOver && <div className="lane-banner">Lane drift: {laneBias.label}</div>}
          </header>
          <div className={`webcam-wrap ${preGame ? 'hidden' : ''}`}>
            <video ref={videoRef} className="webcam" autoPlay playsInline muted />
          </div>
          {preGame && (
            <ul className="legend compact">
              <li>
                <span className="icon">✋</span>
                <span>Open palm to hold the ball</span>
              </li>
              <li>
                <span className="icon">☝️</span>
                <span>Point one finger to throw</span>
              </li>
            </ul>
          )}
        </aside>
      </main>
      <div className={`status status-${status}`}>
        <span>{status}</span>
      </div>
    </div>
  )
}
