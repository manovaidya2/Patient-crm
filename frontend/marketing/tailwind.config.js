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
    },
  },
}
