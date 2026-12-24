<script setup>
import { computed } from 'vue'

const props = defineProps({
  status: { type: String, default: 'stopped' },
  stage: { type: String, default: '' },
  hasRun: { type: Boolean, default: true },
  warning: { type: String, default: '' },
  target: { type: Object, default: null },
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

const hpPercent = computed(() => {
  if (!props.target || !props.target.hp_max) return 0
  return Math.max(0, Math.min(100, Math.round((Number(props.target.hp || 0) / Number(props.target.hp_max)) * 100)))
})

const hpText = computed(() => {
  if (!props.target) return ''
  const fmt = (n) => new Intl.NumberFormat('id-ID').format(Math.max(0, Number(n) || 0))
  return `${fmt(props.target.hp)} / ${fmt(props.target.hp_max)}`
})

const ariaText = computed(() => {
  if (animMode.value === 'prep') return 'Bot sedang menyiapkan perlengkapan'
  if (animMode.value === 'fight') return `Bot sedang bertarung melawan ${props.target?.name || 'monster'}`
  if (animMode.value === 'march') return 'Bot sedang berjalan ke lokasi misi'
  return 'Bot kebingungan mencari musuh'
})
</script>

<template>
  <div
    class="stage-wrap relative mx-auto flex w-full items-end justify-center overflow-hidden rounded-md"
    :class="compact ? 'h-24' : 'h-44 sm:h-48 max-w-lg'"
    :data-mode="animMode"
    role="img"
    :aria-label="ariaText"
  >
    <!-- Live Enemy HP Bar & Nameplate -->
    <div
      v-if="!compact && status === 'running' && target && target.name"
      class="absolute top-2 right-3 z-10 w-44 sm:w-52 rounded border border-[#82622b] bg-black/80 px-2.5 py-1.5 shadow-lg backdrop-blur-xs"
    >
      <div class="flex items-center justify-between gap-1.5 text-[11px]">
        <span class="font-display font-bold text-[#f9db85] truncate">{{ target.name }}</span>
        <span v-if="target.cell" class="shrink-0 rounded bg-[#2a1c12] px-1 text-[9px] text-[#b8aa97] border border-[#5d4c32]/70">
          {{ target.cell }}
        </span>
      </div>
      <div class="mt-1 h-2.5 w-full overflow-hidden rounded-full border border-[#5d4c32]/80 bg-[#140908]">
        <div
          class="h-full rounded-full bg-gradient-to-r from-[#dc2626] to-[#ef4444] transition-all duration-300"
          :style="{ width: `${hpPercent}%` }"
        />
      </div>
      <div class="mt-0.5 flex items-center justify-between text-[10px] font-mono text-[#e5e5e5]">
        <span>HP</span>
        <span>{{ hpText }} ({{ hpPercent }}%)</span>
      </div>
    </div>

    <svg viewBox="0 0 360 155" class="h-full w-auto max-w-full overflow-visible" fill="none">
      <ellipse cx="145" cy="138" rx="30" ry="6" fill="#000000" opacity="0.45" />
      <ellipse v-if="animMode === 'fight'" cx="236" cy="138" rx="24" ry="5.5" fill="#000000" opacity="0.42" />
      <ellipse v-if="animMode === 'lost' || animMode === 'reconnect' || animMode === 'prep'" cx="232" cy="138" rx="28" ry="5" fill="#000000" opacity="0.38" />

      <!-- Idle / Lost floating question marks -->
      <g v-if="animMode === 'lost'" fill="#f2b731" font-family="Cinzel, Georgia, serif" font-weight="900">
        <text x="108" y="45" font-size="18" class="q-mark q-1">?</text>
        <text x="148" y="27" font-size="22" class="q-mark q-2">?</text>
        <text x="186" y="43" font-size="15" class="q-mark q-3">?</text>
      </g>

      <!-- Prep SIAP! + treasure chest -->
      <g v-if="animMode === 'prep'">
        <text x="192" y="37" text-anchor="middle" fill="#f9db85" font-family="Cinzel, Georgia, serif" font-size="15" font-weight="900" class="siap-pop">
          SIAP!
        </text>
        <g class="loot-float" stroke="#1a0d08" stroke-width="2.5">
          <circle cx="222" cy="67" r="9" fill="#0ea5e9" />
          <path d="M219 58 H225 V61 H219 Z" fill="#f2b731" />
          <circle cx="246" cy="55" r="7" fill="#ef4444" />
          <path d="M243 48 H249 V51 H243 Z" fill="#f2b731" />
        </g>
        <g stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
          <path d="M206 99 L212 81 H252 L258 99 Z" fill="#7c4a1d" />
          <rect x="206" y="99" width="52" height="34" rx="4" fill="#925824" />
          <rect x="206" y="97" width="52" height="7" fill="#f2b731" />
          <rect x="226" y="101" width="12" height="11" rx="2" fill="#facc15" />
        </g>
      </g>

      <!-- Reconnect warning icon -->
      <g v-if="animMode === 'reconnect'" class="signal-pulse">
        <circle cx="148" cy="27" r="10" fill="#78350f" stroke="#f59e0b" stroke-width="2.5" />
        <text x="148" y="32" text-anchor="middle" fill="#fef3c7" font-size="14" font-weight="900">!</text>
      </g>

      <!-- Walking dust puffs -->
      <g v-if="animMode === 'march'" fill="#b8aa97" opacity="0.65">
        <circle cx="110" cy="133" r="5" class="dust dust-1" />
        <circle cx="102" cy="128" r="3.5" class="dust dust-2" />
        <circle cx="94" cy="135" r="4" class="dust dust-3" />
      </g>

      <!-- Chibi Knight -->
      <g class="knight-group" stroke="#1a0d08" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
        <path d="M132 83 L116 123 L142 119 L148 85 Z" fill="#b3261e" class="cape-flap" />
        <rect x="131" y="114" width="12" height="21" rx="4" fill="#5b6475" />
        <rect x="147" y="114" width="12" height="21" rx="4" fill="#5b6475" />
        <rect x="129" y="128" width="15" height="8" rx="3" fill="#2c1d16" />
        <rect x="146" y="128" width="15" height="8" rx="3" fill="#2c1d16" />

        <rect x="128" y="85" width="34" height="33" rx="8" fill="#8b97aa" />
        <rect x="128" y="104" width="34" height="8" rx="2" fill="#6b3e1b" />
        <rect x="141" y="104" width="8" height="8" rx="1.5" fill="#f2b731" />

        <path d="M144 45 C152 35 164 41 160 55 C154 51 146 51 140 54 C139 48 141 46 144 45 Z" fill="#d7262b" />
        <path d="M123 69 C123 53 167 53 167 69 V84 C167 89 162 92 156 92 H134 C128 92 123 89 123 84 Z" fill="#aeb9ca" />
        <path d="M132 59 C138 56 152 56 158 59" stroke="#e8eef7" stroke-width="2.5" />

        <rect x="131" y="69" width="28" height="17" rx="5" fill="#f2cba5" />
        <rect x="136" y="74" width="3.5" height="5" rx="1.5" fill="#1a0d08" stroke="none" class="eye-blink" />
        <rect x="150.5" y="74" width="3.5" height="5" rx="1.5" fill="#1a0d08" stroke="none" class="eye-blink" />
        <path d="M141 81.5 Q145 84.5 149 81.5" stroke="#1a0d08" stroke-width="2.2" fill="none" />
        <path d="M123 69 H167" stroke="#5b6475" stroke-width="3" />

        <g class="sword-arm">
          <rect x="111" y="88" width="17" height="10" rx="4" fill="#9eaabd" />
          <path d="M111 91 L108 37 L114 28 L120 37 L118 91 Z" fill="#e6edf7" />
          <path d="M114 32 L114 87" stroke="#ffffff" stroke-width="1.8" opacity="0.8" />
          <rect x="103" y="87" width="22" height="6" rx="2.5" fill="#f2b731" />
          <rect x="111" y="93" width="6" height="12" rx="2" fill="#7c4a1d" />
          <circle cx="114" cy="106" r="3.5" fill="#f2b731" />
        </g>

        <g class="shield-arm">
          <path d="M161 91 L187 95 V111 C187 121 179 127 174 130 C169 127 161 121 161 111 Z" fill="#f2b731" />
          <path d="M165 95 L183 98 V110 C183 118 177 123 174 125 C171 123 165 118 165 110 Z" fill="#1d4ed8" />
          <path
            d="M174 101 L176 106.5 L181.5 107 L177.2 110.6 L178.6 116 L174 113 L169.4 116 L170.8 110.6 L166.5 107 L172 106.5 Z"
            fill="#facc15"
            stroke="none"
          />
        </g>
      </g>

      <!-- Bush (Lost / Reconnect) -->
      <g v-if="animMode === 'lost' || animMode === 'reconnect'" stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
        <path
          d="M201 136 C198 127 204 121 211 121 C214 113 224 111 232 115 C239 112 248 117 248 124 C255 125 258 131 254 136 Z"
          fill="#3f5d2a"
        />
        <path d="M208 130 C215 124 224 123 232 126" stroke="#5f8641" stroke-width="2.5" stroke-linecap="round" />
      </g>

      <!-- Dragon / Enemy & Combat FX (Fight mode) -->
      <g v-if="animMode === 'fight'">
        <g class="slash-arc" stroke="#fef08a" stroke-linecap="round" fill="none">
          <path d="M192 70 Q220 88 204 124" stroke-width="4" />
          <path d="M200 78 Q226 94 214 118" stroke="#ffffff" stroke-width="2" />
        </g>
        <g class="spark-burst" fill="#facc15">
          <circle cx="212" cy="90" r="3" />
          <circle cx="222" cy="80" r="2.2" />
          <circle cx="206" cy="102" r="2" />
        </g>
        <g class="mob-group" stroke="#1a0d08" stroke-width="3" stroke-linejoin="round">
          <path d="M244 94 C264 62 286 60 294 80 C276 86 266 100 268 116 Z" fill="#7d1411" />
          <path d="M214 134 C210 108 222 88 240 88 C258 88 268 108 264 134 C252 138 226 138 214 134 Z" fill="#9c1e1a" />
          <path d="M226 89 L222 72 L236 84 Z" fill="#f2b731" />
          <circle cx="230" cy="109" r="4" fill="#fde047" stroke="#1a0d08" stroke-width="2" />
          <circle cx="248" cy="109" r="4" fill="#fde047" stroke="#1a0d08" stroke-width="2" />
          <path d="M222 124 Q238 130 252 122" stroke="#1a0d08" stroke-width="2.5" fill="none" />
        </g>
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
@keyframes dust-drift { 0% { opacity: 0.7; transform: translate(0, 0) scale(1); } 100% { opacity: 0; transform: translate(-18px, -8px) scale(0.4); } }
@keyframes blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.12); } }

.knight-group { transform-origin: 145px 133px; }
[data-mode="lost"] .knight-group, [data-mode="prep"] .knight-group { animation: knight-idle 2.8s ease-in-out infinite; }
[data-mode="lost"] .sword-arm, [data-mode="prep"] .sword-arm { transform-origin: 122px 93px; animation: sword-idle 2.8s ease-in-out infinite; }
[data-mode="fight"] .knight-group { animation: knight-fight 1.15s ease-in-out infinite; }
[data-mode="fight"] .sword-arm { transform-origin: 122px 93px; animation: sword-swing 1.15s ease-in-out infinite; }
[data-mode="march"] .knight-group { animation: knight-march 0.75s ease-in-out infinite; }
[data-mode="reconnect"] .knight-group { animation: knight-idle 1.4s ease-in-out infinite; }

.cape-flap { transform-origin: 136px 85px; animation: cape-flutter 1.6s ease-in-out infinite; }
.eye-blink { transform-origin: center 76.5px; animation: blink 4.2s ease-in-out infinite; }
.q-mark { animation: q-float 2.4s ease-in-out infinite; }
.q-2 { animation-delay: 0.45s; }
.q-3 { animation-delay: 0.9s; }
.loot-float { animation: knight-idle 2s ease-in-out infinite; }
.siap-pop { animation: q-float 2s ease-in-out infinite; }
.mob-group { transform-origin: 238px 134px; animation: mob-bounce 1.15s ease-in-out infinite; }
.slash-arc, .spark-burst { transform-origin: 206px 96px; animation: slash-flash 1.15s ease-in-out infinite; }
.dust { animation: dust-drift 0.9s ease-out infinite; }
.dust-2 { animation-delay: 0.25s; }
.dust-3 { animation-delay: 0.5s; }
.signal-pulse { transform-origin: 148px 27px; animation: q-float 1.2s ease-in-out infinite; }

@media (prefers-reduced-motion: reduce) {
  .knight-group, .sword-arm, .cape-flap, .eye-blink, .q-mark, .loot-float,
  .siap-pop, .mob-group, .slash-arc, .spark-burst, .dust, .signal-pulse {
    animation: none !important;
  }
}
</style>
