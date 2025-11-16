# Gesture Bowl

Gesture Bowl is a gesture-controlled bowling game built with React, Vite, and HTML5 Canvas. Players roll a bowling ball using MediaPipe hand-tracking gestures: an open palm to grab the ball and an index-point gesture with upward velocity to release it. The project currently supports both solo and two-player modes with five rolls per player, real-time score updates, a lane-drift mechanic that introduces lateral bias after the third roll, and a cascading pin-topple system for more realistic strikes.

## Features

- **Gesture-based controls** powered by MediaPipe Tasks Vision hand tracking (open palm to hold, index finger to throw).
- **Solo and versus modes** with player name input and five-roll limit per player.
- **Scoreboard** displaying per-roll results and totals, plus a bold winner announcement or final score summary.
- **Lane drift mechanic** that biases ball curvature after the third roll to increase difficulty.
- **Pin cascade physics** so falling pins can knock over neighboring pins, improving realism.
- **Webcam feed** embedded alongside the lane for immediate gesture feedback.
- **Black and pink UI theme** with a no-scroll layout optimized for desktop play.

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run the development server:
   ```bash
   npm run dev
   ```
3. Open the provided local URL and allow camera access when prompted.

## Project Structure

```
gesture-bowling/
├── public/
├── src/
│   ├── App.jsx
│   ├── BowlingCanvas.jsx
│   ├── physics.js
│   ├── styles.css
│   ├── useHandTracking.js
│   └── main.jsx
├── package.json
├── vite.config.js
├── README.md
└── .gitignore
```


