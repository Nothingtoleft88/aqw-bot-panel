<template>
  <div class="panel p-10 text-center space-y-3">
    <svg viewBox="0 0 220 110" class="mx-auto h-28 w-auto" fill="none" aria-hidden="true">
      <line x1="20" y1="92" x2="200" y2="92" stroke="#5d4c32" stroke-width="2" stroke-linecap="round" />
      <g class="ghost-bob" stroke="#1a0d08" stroke-width="3">
        <path d="M84 78 C84 44 136 44 136 78 V84 L127 78 L119 85 L110 78 L101 85 L93 78 L84 84 Z" fill="#e5e7eb" />
        <circle cx="101" cy="61" r="3.5" fill="#1a0d08" stroke="none" />
        <circle cx="119" cy="61" r="3.5" fill="#1a0d08" stroke="none" />
        <ellipse cx="110" cy="70" rx="4" ry="3" fill="#1a0d08" stroke="none" />
      </g>
      <g class="tumble" stroke="#82622b" stroke-width="2.2">
        <circle cx="164" cy="82" r="9" />
        <path d="M158 76 L170 88 M170 76 L158 88" />
      </g>
    </svg>
    <p class="font-display text-lg font-bold text-[#f9db85]">Sepi sekali di sini…</p>
    <p class="text-sm text-[#b8aa97]">
      Belum ada bot. Tekan “Tambah bot” untuk memulai petualangan.
    </p>
    <div class="pt-2">
      <slot />
    </div>
  </div>
</template>

<style scoped>
@keyframes ghost { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
@keyframes roll { 0% { transform: translateX(-12px) rotate(0deg); } 100% { transform: translateX(12px) rotate(360deg); } }
.ghost-bob { animation: ghost 3s ease-in-out infinite; }
.tumble { transform-origin: 164px 82px; animation: roll 4s linear infinite alternate; }
@media (prefers-reduced-motion: reduce) {
  .ghost-bob, .tumble { animation: none; }
}
</style>
