<script setup>
import { computed } from 'vue'

const props = defineProps({
  status: { type: String, default: 'stopped' },
  stage: { type: String, default: '' },
  hasRun: { type: Boolean, default: true },
  warning: { type: String, default: '' },
  compact: { type: Boolean, default: false },
})

const animMode = computed(() => {
  if (!props.hasRun && props.status !== 'running') return 'prep'
  if (props.warning) return 'lost'
  if (props.status !== 'running') return 'lost'
  const s = props.stage.toLowerCase()
  if (s.includes('reconnect') || s.includes('terputus') || s.includes('error')) return 'reconnect'
  if (s.includes('join') || s.includes('move') || s.includes('delay') || s.includes('wait')) return 'march'
  return 'fight'
})

const ariaText = computed(() => {
  if (animMode.value === 'prep') return 'Bot sedang menyiapkan perlengkapan'
  if (animMode.value === 'fight') return 'Bot sedang bertarung'
  if (animMode.value === 'march') return 'Bot sedang berjalan ke lokasi misi'
  return 'Bot kebingungan mencari musuh'
})
</script>

<template>
  <div
    class="stage-wrap relative mx-auto flex w-full items-end justify-center overflow-hidden rounded-md"
    :class="compact ? 'h-24' : 'h-36 sm:h-40 max-w-md aspect-[5/2]'"
    :data-mode="animMode"
    role="img"
    :aria-label="ariaText"
  >
    <svg viewBox="0 0 360 150" class="h-full w-auto max-w-full overflow-visible" fill="none">
      <ellipse cx="145" cy="133" rx="30" ry="6" fill="#000000" opacity="0.45" />
      <ellipse v-if="animMode === 'fight'" cx="236" cy="133" rx="24" ry="5.5" fill="#000000" opacity="0.42" />
      <ellipse v-if="animMode === 'lost' || animMode === 'reconnect' || animMode === 'prep'" cx="232" cy="133" rx="28" ry="5" fill="#000000" opacity="0.38" />

      <!-- Idle / Lost floating question marks -->
      <g v-if="animMode === 'lost'" fill="#f2b731" font-family="Cinzel, Georgia, serif" font-weight="900">
        <text x="108" y="42" font-size="18" class="q-mark q-1">?</text>
        <text x="148" y="24" font-size="22" class="q-mark q-2">?</text>
        <text x="186" y="40" font-size="15" class="q-mark q-3">?</text>
      </g>

      <!-- Prep SIAP! + treasure chest -->
      <g v-if="animMode === 'prep'">
        <text x="192" y="34" text-anchor="middle" fill="#f9db85" font-family="Cinzel, Georgia, serif" font-size="15" font-weight="900" class="siap-pop">
          SIAP!
        </text>
        <g class="loot-float" stroke="#1a0d08" stroke-width="2.5">
          <circle cx="222" cy="64" r="9" fill="#0ea5e9" />
          <path d="M219 55 H225 V58 H219 Z" fill="#f2b731" />
          <circle cx="246" cy="52" r="7" fill="#ef4444" />
          <path d="M243 45 H249 V48 H243 Z" fill="#f2b731" />
        </g>
        <g stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
          <path d="M206 96 L212 78 H252 L258 96 Z" fill="#7c4a1d" />
          <rect x="206" y="96" width="52" height="34" rx="4" fill="#925824" />
          <rect x="206" y="94" width="52" height="7" fill="#f2b731" />
          <rect x="226" y="98" width="12" height="11" rx="2" fill="#facc15" />
        </g>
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
        <path d="M132 78 L116 118 L142 114 L148 80 Z" fill="#b3261e" class="cape-flap" />
        <rect x="131" y="109" width="12" height="21" rx="4" fill="#5b6475" />
        <rect x="147" y="109" width="12" height="21" rx="4" fill="#5b6475" />
        <rect x="129" y="123" width="15" height="8" rx="3" fill="#2c1d16" />
        <rect x="146" y="123" width="15" height="8" rx="3" fill="#2c1d16" />

        <rect x="128" y="80" width="34" height="33" rx="8" fill="#8b97aa" />
        <rect x="128" y="99" width="34" height="8" rx="2" fill="#6b3e1b" />
        <rect x="141" y="99" width="8" height="8" rx="1.5" fill="#f2b731" />

        <path d="M144 40 C152 30 164 36 160 50 C154 46 146 46 140 49 C139 43 141 41 144 40 Z" fill="#d7262b" />
        <path d="M123 64 C123 48 167 48 167 64 V79 C167 84 162 87 156 87 H134 C128 87 123 84 123 79 Z" fill="#aeb9ca" />
        <path d="M132 54 C138 51 152 51 158 54" stroke="#e8eef7" stroke-width="2.5" />

        <rect x="131" y="64" width="28" height="17" rx="5" fill="#f2cba5" />
        <rect x="136" y="69" width="3.5" height="5" rx="1.5" fill="#1a0d08" stroke="none" class="eye-blink" />
        <rect x="150.5" y="69" width="3.5" height="5" rx="1.5" fill="#1a0d08" stroke="none" class="eye-blink" />
        <path d="M141 76.5 Q145 79.5 149 76.5" stroke="#1a0d08" stroke-width="2.2" fill="none" />
        <path d="M123 64 H167" stroke="#5b6475" stroke-width="3" />

        <g class="sword-arm">
          <rect x="111" y="83" width="17" height="10" rx="4" fill="#9eaabd" />
          <path d="M111 86 L108 32 L114 23 L120 32 L118 86 Z" fill="#e6edf7" />
          <path d="M114 27 L114 82" stroke="#ffffff" stroke-width="1.8" opacity="0.8" />
          <rect x="103" y="82" width="22" height="6" rx="2.5" fill="#f2b731" />
          <rect x="111" y="88" width="6" height="12" rx="2" fill="#7c4a1d" />
          <circle cx="114" cy="101" r="3.5" fill="#f2b731" />
        </g>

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

      <!-- Bush (Lost / Reconnect) -->
      <g v-if="animMode === 'lost' || animMode === 'reconnect'" stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
        <path
          d="M201 131 C198 122 204 116 211 116 C214 108 224 106 232 110 C239 107 248 112 248 119 C255 120 258 126 254 131 Z"
          fill="#3f5d2a"
        />
        <path d="M208 125 C215 119 224 118 232 121" stroke="#5f8641" stroke-width="2.5" stroke-linecap="round" />
      </g>

      <!-- Dragon Enemy & Combat FX (Fight mode) -->
      <g v-if="animMode === 'fight'">
        <g class="slash-arc" stroke="#fef08a" stroke-linecap="round" fill="none">
          <path d="M192 64 Q220 82 204 118" stroke-width="4" />
          <path d="M200 72 Q226 88 214 112" stroke="#ffffff" stroke-width="2" />
        </g>
        <g class="spark-burst" fill="#facc15">
          <circle cx="212" cy="84" r="3" />
          <circle cx="222" cy="74" r="2.2" />
          <circle cx="206" cy="96" r="2" />
        </g>
        <g class="mob-group" stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
          <path d="M244 88 C264 56 286 54 294 74 C276 80 266 94 268 110 Z" fill="#7d1411" />
          <path d="M214 128 C210 102 222 82 240 82 C258 82 268 102 264 128 C252 132 226 132 214 128 Z" fill="#9c1e1a" />
          <path d="M226 83 L222 66 L236 78 Z" fill="#f2b731" />
          <circle cx="230" cy="103" r="4" fill="#fde047" stroke="#1a0d08" stroke-width="2" />
          <circle cx="248" cy="103" r="4" fill="#fde047" stroke="#1a0d08" stroke-width="2" />
          <path d="M222 118 Q238 124 252 116" stroke="#1a0d08" stroke-width="2.5" fill="none" />
        </g>
        <text x="238" y="64" text-anchor="middle" fill="#fca5a5" font-family="Cinzel, Georgia, serif" font-size="13" font-weight="900" class="dmg-pop">
          -999
        </text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.stage-wrap {
  background: radial-gradient(ellipse at 50% 95%, rgba(230, 179, 51, 0.08), transparent 62%);
}
@keyframes knight-idle { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-2.5px); } }
@keyframes knight-fight { 0%, 100% { transform: translateX(0) translateY(0); } 30% { transform: translateX(14px) translateY(-4px); } 55% { transform: translateX(4px) translateY(0); } }
@keyframes knight-march { 0%, 100% { transform: translateY(0) rotate(-1deg); } 50% { transform: translateY(-6px) rotate(1deg); } }
@keyframes sword-swing { 0%, 100% { transform: rotate(0deg); } 25% { transform: rotate(-28deg); } 45% { transform: rotate(52deg); } 70% { transform: rotate(8deg); } }
@keyframes sword-idle { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(-3deg); } }
@keyframes cape-flutter { 0%, 100% { transform: skewX(0deg); } 50% { transform: skewX(-6deg); } }
@keyframes q-float { 0%, 100% { transform: translateY(0); opacity: 0.35; } 50% { transform: translateY(-7px); opacity: 1; } }
@keyframes mob-bounce { 0%, 100% { transform: translateY(0) scaleX(1) scaleY(1); } 38% { transform: translateX(5px) translateY(-4px) scaleX(0.94) scaleY(1.05); } 50% { transform: translateX(8px) scaleY(0.9) scaleX(1.08); } }
@keyframes slash-flash { 0%, 28%, 100% { opacity: 0; transform: scale(0.75); } 42% { opacity: 1; transform: scale(1.08); } 56% { opacity: 0.2; transform: scale(1); } }
@keyframes pop-up { 0%, 30%, 100% { opacity: 0; transform: translateY(8px); } 46% { opacity: 1; transform: translateY(-4px); } 76% { opacity: 0; transform: translateY(-14px); } }
@keyframes dust-drift { 0% { opacity: 0.7; transform: translate(0, 0) scale(1); } 100% { opacity: 0; transform: translate(-18px, -8px) scale(0.4); } }
@keyframes blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.12); } }

.knight-group { transform-origin: 145px 128px; }
[data-mode="lost"] .knight-group, [data-mode="prep"] .knight-group { animation: knight-idle 2.8s ease-in-out infinite; }
[data-mode="lost"] .sword-arm, [data-mode="prep"] .sword-arm { transform-origin: 122px 88px; animation: sword-idle 2.8s ease-in-out infinite; }
[data-mode="fight"] .knight-group { animation: knight-fight 1.15s ease-in-out infinite; }
[data-mode="fight"] .sword-arm { transform-origin: 122px 88px; animation: sword-swing 1.15s ease-in-out infinite; }
[data-mode="march"] .knight-group { animation: knight-march 0.75s ease-in-out infinite; }
[data-mode="reconnect"] .knight-group { animation: knight-idle 1.4s ease-in-out infinite; }

.cape-flap { transform-origin: 136px 80px; animation: cape-flutter 1.6s ease-in-out infinite; }
.eye-blink { transform-origin: center 71.5px; animation: blink 4.2s ease-in-out infinite; }
.q-mark { animation: q-float 2.4s ease-in-out infinite; }
.q-2 { animation-delay: 0.45s; }
.q-3 { animation-delay: 0.9s; }
.loot-float { animation: knight-idle 2s ease-in-out infinite; }
.siap-pop { animation: q-float 2s ease-in-out infinite; }
.mob-group { transform-origin: 238px 128px; animation: mob-bounce 1.15s ease-in-out infinite; }
.slash-arc, .spark-burst { transform-origin: 206px 90px; animation: slash-flash 1.15s ease-in-out infinite; }
.dmg-pop { animation: pop-up 1.15s ease-out infinite; }
.dust { animation: dust-drift 0.9s ease-out infinite; }
.dust-2 { animation-delay: 0.25s; }
.dust-3 { animation-delay: 0.5s; }
.signal-pulse { transform-origin: 148px 24px; animation: q-float 1.2s ease-in-out infinite; }

@media (prefers-reduced-motion: reduce) {
  .knight-group, .sword-arm, .cape-flap, .eye-blink, .q-mark, .loot-float,
  .siap-pop, .mob-group, .slash-arc, .spark-burst, .dmg-pop, .dust, .signal-pulse {
    animation: none !important;
  }
}
</style>
