import { useEffect, useRef, useState } from 'react'
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

const WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.1/wasm'
const MODEL_PRIMARY = `${import.meta.env.BASE_URL}models/hand_landmarker.task`
const MODEL_FALLBACK = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task'

const distance2d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

const createInitialHandState = () => ({
  present: false,
  position: { x: 0.5, y: 0.5 },
  velocity: 0,
  horizontalVelocity: 0,
  verticalVelocity: 0,
  wristRotation: 0,
  palmOpen: false,
  fist: false,
  twoFinger: false,
  indexPoint: false,
  thumbsUp: false,
  timestamp: 0,
  handedness: null,
  confidence: 0
})

const isFingerExtended = (landmarks, tipIndex, pipIndex) => landmarks[tipIndex].y < landmarks[pipIndex].y - 0.01

export default function useHandTracking() {
  const videoRef = useRef(null)
  const [status, setStatus] = useState('loading')
  const [hand, setHand] = useState(createInitialHandState)
  const historyRef = useRef([])
  const lastEmitRef = useRef(0)

  useEffect(() => {
    let active = true
    let landmarker
    let frameHandle
    let stream

    const start = async () => {
      try {
        setStatus('initializing')
        const fileset = await FilesetResolver.forVisionTasks(WASM_PATH)
        if (!active) return
        const modelAssetPath = await pickModelAsset()
        landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.6,
          minTrackingConfidence: 0.5
        })
        setStatus('awaiting-camera')
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 960, height: 720 } })
        if (!active) return
        const element = videoRef.current
        if (!element) return
        element.srcObject = stream
        element.playsInline = true
        element.muted = true
        await element.play()
        setStatus('ready')
        const loop = () => {
          if (!active) return
          if (element.readyState >= 2) {
            const time = performance.now()
            const results = landmarker.detectForVideo(element, time)
            processResults(results, element, time)
          }
          frameHandle = requestAnimationFrame(loop)
        }
        loop()
      } catch (error) {
        if (error?.name === 'NotAllowedError') {
          setStatus('permission-denied')
        } else {
          setStatus('error')
        }
      }
    }

    const pickModelAsset = async () => {
      try {
        const response = await fetch(MODEL_PRIMARY, { method: 'HEAD' })
        if (response.ok) return MODEL_PRIMARY
      } catch (_) {
        /* ignore */
      }
      return MODEL_FALLBACK
    }

    const processResults = (results, element, time) => {
      if (!results?.landmarks?.length) {
        historyRef.current = []
        if (hand.present || status === 'ready') {
          emitHandState({ ...createInitialHandState(), timestamp: time })
        }
        return
      }
      const landmarks = results.landmarks[0]
      const wrist = landmarks[0]
      const indexMcp = landmarks[5]
      const pinkyMcp = landmarks[17]
      const indexTip = landmarks[8]
      const middleTip = landmarks[12]
      const ringTip = landmarks[16]
      const pinkyTip = landmarks[20]
      const thumbTip = landmarks[4]
      const width = element.videoWidth || 960
      const height = element.videoHeight || 720
      const mirroredX = 1 - landmarks[9].x
      const clampedX = Math.min(Math.max(mirroredX, 0), 1)
      const clampedY = Math.min(Math.max(landmarks[9].y, 0), 1)
      const timestamp = time
      historyRef.current.push({ x: clampedX, y: clampedY, t: timestamp })
      if (historyRef.current.length > 18) historyRef.current.shift()
      const sampleCount = historyRef.current.length
      let velocity = 0
      let horizontalVelocity = 0
      let verticalVelocity = 0
      if (sampleCount >= 2) {
        const first = historyRef.current[0]
        const last = historyRef.current[sampleCount - 1]
        const dt = (last.t - first.t) / 1000
        if (dt > 0) {
          const dx = (last.x - first.x) * width
          const dy = (last.y - first.y) * height
          velocity = Math.hypot(dx, dy) / dt
          horizontalVelocity = dx / dt
          verticalVelocity = dy / dt
        }
      }
      const spread = (
        distance2d(thumbTip, indexTip) +
        distance2d(indexTip, middleTip) +
        distance2d(middleTip, ringTip) +
        distance2d(ringTip, pinkyTip)
      ) / 4
      const palmOpen = spread > 0.17
      const fist = spread < 0.1
      const indexExtended = isFingerExtended(landmarks, 8, 6)
      const middleExtended = isFingerExtended(landmarks, 12, 10)
      const ringExtended = isFingerExtended(landmarks, 16, 14)
      const pinkyExtended = isFingerExtended(landmarks, 20, 18)
      const twoFinger = indexExtended && middleExtended && !ringExtended && !pinkyExtended
      const indexPoint = indexExtended && !middleExtended && !ringExtended && !pinkyExtended
      const thumbsUp = thumbTip.y < wrist.y - 0.05 && !indexExtended && !middleExtended && !ringExtended && !pinkyExtended
      const wristRotation = Math.atan2(pinkyMcp.y - indexMcp.y, pinkyMcp.x - indexMcp.x)
      const handedness = results.handednesses?.[0]?.[0]?.categoryName ?? null
      const confidence = results.handednesses?.[0]?.[0]?.score ?? 0
      emitHandState({
        present: true,
        position: { x: clampedX, y: clampedY },
        velocity,
        horizontalVelocity,
        verticalVelocity,
        wristRotation,
        palmOpen,
        fist,
        twoFinger,
        indexPoint,
        thumbsUp,
        timestamp,
        handedness,
        confidence
      })
    }

    const emitHandState = nextState => {
      const now = performance.now()
      if (now - lastEmitRef.current < 16 && nextState.present) return
      lastEmitRef.current = now
      setHand(nextState)
    }

    start()

    return () => {
      active = false
      cancelAnimationFrame(frameHandle)
      if (stream) stream.getTracks().forEach(track => track.stop())
      if (landmarker) landmarker.close()
    }
  }, [])

  return { videoRef, status, hand }
}
