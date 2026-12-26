/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // From design-tokens.json ui.colors
      colors: {
        spark: '#F5A623',
        flame: '#FF5A36',
        ink: '#FAF6F0',
        'ink-soft': '#C9BFB3',
      },
      fontFamily: {
        sans: ['"Pretendard Variable"', 'Pretendard', '-apple-system', 'BlinkMacSystemFont', '"Noto Sans KR"', 'sans-serif'],
        serif: ['"Noto Serif KR"', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};
