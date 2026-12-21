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
      },
      animation: {
        'notify-pop': 'notify-pop .35s cubic-bezier(.2,.8,.2,1) both',
        'notify-check': 'notify-check .45s ease-out .15s both',
        'notify-progress': 'notify-progress 3s linear both',
      },
    },
  },
}
