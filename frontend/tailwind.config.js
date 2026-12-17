/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: '#8d6fde',
        accent: {
          DEFAULT: '#6d55bd',
          strong: '#4a3e8a',
          muted: '#d9cffa',
          soft: '#ebe5ff',
          subtle: '#f7f5ff',
          focus: '#a28ae5',
        },
        secondary: {
          DEFAULT: '#f0883e',
          soft: '#ffc387',
        },
        ink: '#100f12',
        muted: {
          DEFAULT: '#65646e',
          strong: '#535862',
        },
        surface: {
          DEFAULT: '#ffffff',
          alt: '#fafafa',
          card: '#fbfaff',
          warm: '#fce7da',
          'warm-light': '#fdf2eb',
          'purple-dark': '#302650',
          night: '#0e0b1a',
        },
        border: {
          DEFAULT: '#d2d2d5',
          subtle: '#f0f0f0',
        },
        danger: '#c62424',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"SFMono-Regular"', 'Consolas', 'monospace'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
      },
      boxShadow: {
        'illustration-sm': '0 1px 2px #100f1214',
        'illustration-md': '0 2px 5px #8d6fde33',
        'illustration-soft': '0 0 12px #0000001f',
        'control-glow': '0 0 16px rgba(109, 85, 189, 0.35)',
      },
      borderRadius: {
        '2xl': '1.5rem',
        '3xl': '2rem',
        '4xl': '2.5rem',
      },
    },
  },
  plugins: [],
};
