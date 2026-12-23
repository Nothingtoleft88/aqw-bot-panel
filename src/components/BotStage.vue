<script setup>
import { computed } from 'vue'

const props = defineProps({
  status: { type: String, default: 'stopped' },
  stage: { type: String, default: '' },
})

const animMode = computed(() => {
  if (props.status !== 'running') return 'idle'
  const s = props.stage.toLowerCase()
  if (s.includes('reconnect') || s.includes('terputus') || s.includes('error')) return 'reconnect'
  if (s.includes('join') || s.includes('move') || s.includes('delay') || s.includes('wait')) return 'march'
  return 'fight'
})
</script>

<template>
  <div
    class="stage-wrap relative mx-auto flex h-36 sm:h-40 w-full items-end justify-center overflow-hidden rounded-md"
    :data-mode="animMode"
    role="img"
    :aria-label="animMode === 'idle' ? 'Ksatria sedang berhenti menunggu perintah' : 'Ksatria sedang menjalankan misi'"
  >
    <svg viewBox="0 0 360 150" class="h-full w-auto max-w-full overflow-visible" fill="none">
      <!-- Subtle ground shadow -->
      <ellipse cx="145" cy="133" rx="30" ry="6" fill="#000000" opacity="0.45" class="knight-shadow" />
      <ellipse
        v-if="animMode === 'fight'"
        cx="236"
        cy="133"
        rx="24"
        ry="5.5"
        fill="#000000"
        opacity="0.42"
        class="mob-shadow"
      />
      <ellipse
        v-if="animMode === 'idle' || animMode === 'reconnect'"
        cx="228"
        cy="133"
        rx="28"
        ry="5"
        fill="#000000"
        opacity="0.38"
      />

      <!-- Idle floating question marks -->
      <g v-if="animMode === 'idle'" fill="#f2b731" font-family="Cinzel, Georgia, serif" font-weight="900">
        <text x="108" y="42" font-size="18" class="q-mark q-1">?</text>
        <text x="148" y="24" font-size="22" class="q-mark q-2">?</text>
        <text x="186" y="40" font-size="15" class="q-mark q-3">?</text>
      </g>

      <!-- Reconnect warning icon -->
      <g v-if="animMode === 'reconnect'" class="signal-pulse">
        <circle cx="148" cy="24" r="10" fill="#78350f" stroke="#f59e0b" stroke-width="2.5" />
        <text x="148" y="29" text-anchor="middle" fill="#fef3c7" font-size="14" font-weight="900">!</text>
      </g>

      <!-- Walking dust puffs -->
      <g v-if="animMode === 'march'" fill="#b8aa97" opacity="0.65">
        <circle cx="110" cy="128" r="5" class="dust dust-1" />
        <circle cx="102" cy="123" r="3.5" class="dust dust-2" />
        <circle cx="94" cy="130" r="4" class="dust dust-3" />
      </g>

      <!-- Chibi Knight -->
      <g class="knight-group" stroke="#1a0d08" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
        <!-- Flowing cape -->
        <path d="M132 78 L116 118 L142 114 L148 80 Z" fill="#b3261e" class="cape-flap" />

        <!-- Legs / boots -->
        <rect x="131" y="109" width="12" height="21" rx="4" fill="#5b6475" class="leg-left" />
        <rect x="147" y="109" width="12" height="21" rx="4" fill="#5b6475" class="leg-right" />
        <rect x="129" y="123" width="15" height="8" rx="3" fill="#2c1d16" />
        <rect x="146" y="123" width="15" height="8" rx="3" fill="#2c1d16" />

        <!-- Torso & belt -->
        <rect x="128" y="80" width="34" height="33" rx="8" fill="#8b97aa" />
        <rect x="128" y="99" width="34" height="8" rx="2" fill="#6b3e1b" />
        <rect x="141" y="99" width="8" height="8" rx="1.5" fill="#f2b731" />

        <!-- Helmet & plume -->
        <path d="M144 40 C152 30 164 36 160 50 C154 46 146 46 140 49 C139 43 141 41 144 40 Z" fill="#d7262b" class="plume-bob" />
        <path d="M123 64 C123 48 167 48 167 64 V79 C167 84 162 87 156 87 H134 C128 87 123 84 123 79 Z" fill="#aeb9ca" />
        <path d="M132 54 C138 51 152 51 158 54" stroke="#e8eef7" stroke-width="2.5" />

        <!-- Face visor -->
        <rect x="131" y="64" width="28" height="17" rx="5" fill="#f2cba5" />
        <rect x="136" y="69" width="3.5" height="5" rx="1.5" fill="#1a0d08" stroke="none" class="eye-blink" />
        <rect x="150.5" y="69" width="3.5" height="5" rx="1.5" fill="#1a0d08" stroke="none" class="eye-blink" />
        <path d="M141 76.5 Q145 79.5 149 76.5" stroke="#1a0d08" stroke-width="2.2" fill="none" />

        <!-- Helmet top guard -->
        <path d="M123 64 H167" stroke="#5b6475" stroke-width="3" />

        <!-- Sword arm -->
        <g class="sword-arm">
          <rect x="111" y="83" width="17" height="10" rx="4" fill="#9eaabd" />
          <!-- Blade -->
          <path d="M111 86 L108 32 L114 23 L120 32 L118 86 Z" fill="#e6edf7" />
          <path d="M114 27 L114 82" stroke="#ffffff" stroke-width="1.8" opacity="0.8" />
          <!-- Guard & hilt -->
          <rect x="103" y="82" width="22" height="6" rx="2.5" fill="#f2b731" />
          <rect x="111" y="88" width="6" height="12" rx="2" fill="#7c4a1d" />
          <circle cx="114" cy="101" r="3.5" fill="#f2b731" />
        </g>

        <!-- Shield arm -->
        <g class="shield-arm">
          <path d="M161 86 L187 90 V106 C187 116 179 122 174 125 C169 122 161 116 161 106 Z" fill="#f2b731" />
          <path d="M165 90 L183 93 V105 C183 113 177 118 174 120 C171 118 165 113 165 105 Z" fill="#1d4ed8" />
          <path
            d="M174 96 L176 101.5 L181.5 102 L177.2 105.6 L178.6 111 L174 108 L169.4 111 L170.8 105.6 L166.5 102 L172 101.5 Z"
            fill="#facc15"
            stroke="none"
          />
        </g>
      </g>

      <!-- Bush (Idle / Reconnect) -->
      <g v-if="animMode === 'idle' || animMode === 'reconnect'" stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
        <path
          d="M201 131 C198 122 204 116 211 116 C214 108 224 106 232 110 C239 107 248 112 248 119 C255 120 258 126 254 131 Z"
          fill="#3f5d2a"
        />
        <path
          d="M208 125 C215 119 224 118 232 121"
          stroke="#5f8641"
          stroke-width="2.5"
          stroke-linecap="round"
        />
      </g>

      <!-- Enemy Slime & Combat FX (Fight mode) -->
      <g v-if="animMode === 'fight'">
        <g class="slash-arc" stroke="#fef08a" stroke-linecap="round" fill="none">
          <path d="M192 66 Q220 82 204 118" stroke-width="4" />
          <path d="M200 72 Q226 88 214 112" stroke="#ffffff" stroke-width="2" />
        </g>

        <g class="spark-burst" fill="#facc15">
          <circle cx="212" cy="84" r="3" />
          <circle cx="222" cy="74" r="2.2" />
          <circle cx="206" cy="96" r="2" />
        </g>

        <g class="mob-group" stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
          <path
            d="M214 128 C210 105 220 88 236 88 C252 88 262 105 258 128 C252 132 220 132 214 128 Z"
            fill="#6d28d9"
          />
          <path d="M222 102 C226 95 232 94 236 95" stroke="#c4b5fd" stroke-width="2.5" stroke-linecap="round" />
          <circle cx="228" cy="112" r="3.2" fill="#fde047" stroke="none" />
          <circle cx="244" cy="112" r="3.2" fill="#fde047" stroke="none" />
          <path d="M231 121 H241" stroke="#1a0d08" stroke-width="2.5" stroke-linecap="round" />
        </g>

        <text
          x="236"
          y="76"
          text-anchor="middle"
          fill="#f9db85"
          font-family="Instrument Sans, sans-serif"
          font-size="11"
          font-weight="700"
          class="dmg-pop"
        >
          HIT!
        </text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.stage-wrap {
  background: radial-gradient(ellipse at 50% 95%, rgba(230, 179, 51, 0.08), transparent 62%);
}

@keyframes knight-idle {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-2.5px); }
}

@keyframes knight-fight {
  0%, 100% { transform: translateX(0) translateY(0); }
  30% { transform: translateX(14px) translateY(-4px); }
  55% { transform: translateX(4px) translateY(0); }
}

@keyframes knight-march {
  0%, 100% { transform: translateY(0) rotate(-1deg); }
  50% { transform: translateY(-6px) rotate(1deg); }
}

@keyframes sword-swing {
  0%, 100% { transform: rotate(0deg); }
  25% { transform: rotate(-28deg); }
  45% { transform: rotate(52deg); }
  70% { transform: rotate(8deg); }
}

@keyframes sword-idle {
  0%, 100% { transform: rotate(0deg); }
  50% { transform: rotate(-3deg); }
}

@keyframes cape-flutter {
  0%, 100% { transform: skewX(0deg); }
  50% { transform: skewX(-6deg); }
}

@keyframes q-float {
  0%, 100% { transform: translateY(0); opacity: 0.35; }
  50% { transform: translateY(-7px); opacity: 1; }
}

@keyframes mob-bounce {
  0%, 100% { transform: translateY(0) scaleX(1) scaleY(1); }
  38% { transform: translateX(5px) translateY(-4px) scaleX(0.92) scaleY(1.06); }
  50% { transform: translateX(8px) scaleY(0.88) scaleX(1.1); }
}

@keyframes slash-flash {
  0%, 28%, 100% { opacity: 0; transform: scale(0.75); }
  42% { opacity: 1; transform: scale(1.08); }
  56% { opacity: 0.2; transform: scale(1); }
}

@keyframes pop-up {
  0%, 30%, 100% { opacity: 0; transform: translateY(8px); }
  46% { opacity: 1; transform: translateY(-4px); }
  76% { opacity: 0; transform: translateY(-14px); }
}

@keyframes dust-drift {
  0% { opacity: 0.7; transform: translate(0, 0) scale(1); }
  100% { opacity: 0; transform: translate(-18px, -8px) scale(0.4); }
}

@keyframes blink {
  0%, 92%, 100% { transform: scaleY(1); }
  95% { transform: scaleY(0.12); }
}

.knight-group {
  transform-origin: 145px 128px;
}

[data-mode="idle"] .knight-group {
  animation: knight-idle 2.8s ease-in-out infinite;
}

[data-mode="idle"] .sword-arm {
  transform-origin: 122px 88px;
  animation: sword-idle 2.8s ease-in-out infinite;
}

[data-mode="fight"] .knight-group {
  animation: knight-fight 1.15s ease-in-out infinite;
}

[data-mode="fight"] .sword-arm {
  transform-origin: 122px 88px;
  animation: sword-swing 1.15s ease-in-out infinite;
}

[data-mode="march"] .knight-group {
  animation: knight-march 0.75s ease-in-out infinite;
}

[data-mode="reconnect"] .knight-group {
  animation: knight-idle 1.4s ease-in-out infinite;
}

.cape-flap {
  transform-origin: 136px 80px;
  animation: cape-flutter 1.6s ease-in-out infinite;
}

.eye-blink {
  transform-origin: center 71.5px;
  animation: blink 4.2s ease-in-out infinite;
}

.q-mark {
  animation: q-float 2.4s ease-in-out infinite;
}
.q-2 { animation-delay: 0.45s; }
.q-3 { animation-delay: 0.9s; }

.mob-group {
  transform-origin: 236px 128px;
  animation: mob-bounce 1.15s ease-in-out infinite;
}

.slash-arc,
.spark-burst {
  transform-origin: 206px 90px;
  animation: slash-flash 1.15s ease-in-out infinite;
}

.dmg-pop {
  animation: pop-up 1.15s ease-out infinite;
}

.dust {
  animation: dust-drift 0.9s ease-out infinite;
}
.dust-2 { animation-delay: 0.25s; }
.dust-3 { animation-delay: 0.5s; }

.signal-pulse {
  transform-origin: 148px 24px;
  animation: q-float 1.2s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  .knight-group,
  .sword-arm,
  .cape-flap,
  .eye-blink,
  .q-mark,
  .mob-group,
  .slash-arc,
  .spark-burst,
  .dmg-pop,
  .dust,
  .signal-pulse {
    animation: none !important;
  }
}
</style>
