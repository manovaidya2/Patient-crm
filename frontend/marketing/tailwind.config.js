/** @type {import('tailwindcss').Config} */
export default {
  content: { relative: true, files: ['./index.html', './src/**/*.{js,jsx}'] },
  prefix: 'tw-',
  important: '#root',
  corePlugins: { preflight: false },
  theme: {
    extend: {
      fontFamily: { display: ['Manrope', 'sans-serif'], body: ['Inter', 'sans-serif'] },
      colors: {
        cream: '#F6F0E3',
        ivory: '#FBF7ED',
        charcoal: '#273238',
        cardline: '#DED2BD',
        teal: { 950: '#062B29', 800: '#0F4642', 700: '#175C56' },
      },
      keyframes: {
        'notify-pop': {
          '0%': { opacity: '0', transform: 'scale(.6)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        'notify-check': {
          '0%': { strokeDashoffset: '24px' },
          '100%': { strokeDashoffset: '0px' },
        },
        'notify-progress': {
          '0%': { width: '100%' },
          '100%': { width: '0%' },
        },
        'chart-fade': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'chart-draw': {
          from: { strokeDashoffset: '100px' },
          to: { strokeDashoffset: '0px' },
        },
        'chart-bar': {
          from: { transform: 'scaleX(0)' },
          to: { transform: 'scaleX(1)' },
        },
        'chart-ring': {
          from: { strokeDasharray: '0 100' },
          to: { strokeDasharray: 'var(--chart-v, 0) var(--chart-g, 100)' },
        },
        'chart-pulse': {
          '0%': { transform: 'scale(1)', opacity: '.55' },
          '100%': { transform: 'scale(2.8)', opacity: '0' },
        },
      },
      animation: {
        'notify-pop': 'notify-pop .35s cubic-bezier(.2,.8,.2,1) both',
        'notify-check': 'notify-check .45s ease-out .15s both',
        'notify-progress': 'notify-progress 3s linear both',
        'chart-fade': 'chart-fade .6s ease-out both',
        'chart-draw': 'chart-draw 1.4s cubic-bezier(.4,0,.2,1) both',
        'chart-bar': 'chart-bar .9s cubic-bezier(.2,.8,.2,1) both',
        'chart-ring': 'chart-ring 1.2s cubic-bezier(.2,.8,.2,1) both',
        'chart-pulse': 'chart-pulse 2.2s ease-out infinite',
      },
    },
  },
}
