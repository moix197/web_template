import type { Config } from "tailwindcss";

const config: Config = {
    darkMode: "class", // Enable class-based dark mode
    content: ["./packages/**/*.{js,ts,jsx,tsx}"],
    theme: {
        extend: {
            height: {
                screen: "100svh",
            },
            colors: {
                // Existing custom colors (KEEP ALL)
                text: "#000",
                primary: "var(--color-primary)",
                "primary-600": "#111827",
                secondary: "var(--color-secondary)",
                third: "var(--color-third)",
                "third-dark": "var(--color-third-dark)",
                "third-darker": "var(--color-third-darker)",
                fourth: "var(--color-fourth)",
                thirdDark: "var(--color-third-dark)",
                error: "var(--color-error)",
                "error-strong": "var(--color-error-strong)",
                success: "var(--color-success)",
                "success-strong": "var(--color-success-strong)",
                successStrong: "#064E3B",
                action: "var(--color-action)",
                "action-hover": "var(--color-action-hover)",
                link: "var(--color-link)",
                button: "var(--color-button)",
                "button-text": "var(--color-button-text)",
                "button-hover": "var(--color-button-hover)",
                "button-hover-text": "var(--color-button-hover-text)",
                "third-dark-text": "var(--color-third-dark-text)",
                "third-text": "var(--color-third-text)",
                "accent-text": "var(--color-accent-text)",
                info: {
                    DEFAULT: "var(--color-info)",
                    border: "var(--color-info-border)",
                    foreground: "var(--color-info-foreground)",
                    icon: "var(--color-info-icon)",
                },

                // shadcn/ui CSS variables
                border: "hsl(var(--border))",
                input: "hsl(var(--input))",
                ring: "hsl(var(--ring))",
                background: "hsl(var(--background))",
                foreground: "hsl(var(--foreground))",
                destructive: {
                    DEFAULT: "hsl(var(--destructive))",
                    foreground: "hsl(var(--destructive-foreground))",
                },
                muted: {
                    DEFAULT: "hsl(var(--muted))",
                    // A little of the text colour keeps it readable (4.5:1) on `primary` too.
                    foreground: "color-mix(in srgb, hsl(var(--muted-foreground)) 85%, hsl(var(--foreground)))",
                },
                accent: {
                    DEFAULT: "hsl(var(--accent))",
                    foreground: "hsl(var(--accent-foreground))",
                },
                popover: {
                    DEFAULT: "hsl(var(--popover))",
                    foreground: "hsl(var(--popover-foreground))",
                },
                card: {
                    DEFAULT: "hsl(var(--card))",
                    foreground: "hsl(var(--card-foreground))",
                },

                // Custom app colors
                "gray-hover": "var(--gray-hover)",
                "sidenav-active": "hsl(var(--sidenav-active))",
            },
            backgroundImage: {
                paperBg: "url(/images/bg/paper_bg.jpg)",
                "gradient-radial": "radial-gradient(var(--tw-gradient-stops))",
                "gradient-conic":
                    "conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))",
            },

            boxShadow: {
                black: "0px -1px 20px 10px rgba(0,0,0,1)",
                "black-sm": "2px 2px 9px 4px rgba(0,0,0,1)",
                "black-xs": "0px 0px 8px 0px rgba(0,0,0,1)",
                third: "0px -1px 12px -4px rgba(10,133,92,1)",
                red: "0px -1px 12px -4px rgba(248,113,113,1)",
            },
            fill: {
                third: "#1D4ED8",
            },
            fontSize: {
                // Body sizes
                "body-sm": "clamp(0.75rem, 0.35rem + 0.8vw, 0.9rem)", // ~12px -> 14px
                body: "clamp(0.875rem, 0.45rem + 0.9vw, 1rem)", // ~14px -> 16px
                "body-lg": "clamp(1rem, 0.55rem + 1vw, 1.125rem)", // ~16px -> 18px

                // Headings
                h6: "clamp(0.9rem, 0.45rem + 1.2vw, 1rem)", // small heading
                h5: "clamp(1rem, 0.6rem + 1.4vw, 1.125rem)",
                h4: "clamp(1.125rem, 0.7rem + 1.6vw, 1.375rem)",
                h3: "clamp(1.25rem, 0.8rem + 1.8vw, 1.625rem)",
                h2: "clamp(1.5rem, 0.9rem + 2.1vw, 2rem)",
                h1: "clamp(1.875rem, 1rem + 2.8vw, 2.75rem)",

                // Utility sizes (if you want the exact traditional names available)
                xs: "clamp(0.7rem, 0.35rem + 0.6vw, 0.8rem)",
                sm: "clamp(0.8rem, 0.4rem + 0.7vw, 0.9rem)",
                base: "clamp(0.9rem, 0.45rem + 0.9vw, 1rem)",
                lg: "clamp(1.05rem, 0.55rem + 1.1vw, 1.125rem)",
                xl: "clamp(1.25rem, 0.75rem + 1.6vw, 1.5rem)",
                "2xl": "clamp(1.5rem, 0.9rem + 2.0vw, 2rem)",
                "3xl": "clamp(1.875rem, 1.1rem + 2.4vw, 2.5rem)",
                "4xl": "clamp(2.25rem, 1.4rem + 2.8vw, 3rem)",
                "5xl": "clamp(2.5rem, 1.6rem + 3.2vw, 3.5rem)",
            },

            // Optional: default line-heights tuned for readability with fluid sizes
            lineHeight: {
                relaxed: "1.6",
                prose: "1.65",
            },

            // shadcn/ui border radius
            borderRadius: {
                lg: "var(--radius)",
                md: "calc(var(--radius) - 2px)",
                sm: "calc(var(--radius) - 4px)",
            },
            keyframes: {
                // === Fades ===
                fade_in: {
                    "0%": { opacity: 0 },
                    "100%": { opacity: 1 },
                },
                fade_out: {
                    "0%": { opacity: 1 },
                    "100%": { opacity: 0 },
                },
                fade_in_up: {
                    "0%": { transform: "translateY(20px)", opacity: 0 },
                    "100%": { transform: "translateY(0)", opacity: 1 },
                },

                // === Slides ===
                slide_up: {
                    "0%": { transform: "translateY(100%)", opacity: 0 },
                    "100%": { transform: "translateY(0)", opacity: 1 },
                },
                slide_down: {
                    "0%": { transform: "translateY(-100%)", opacity: 0 },
                    "100%": { transform: "translateY(0)", opacity: 1 },
                },
                slide_in_left: {
                    "0%": { transform: "translateX(-100%)", opacity: 0 },
                    "100%": { transform: "translateX(0)", opacity: 1 },
                },
                slide_in_right: {
                    "0%": { transform: "translateX(100%)", opacity: 0 },
                    "100%": { transform: "translateX(0)", opacity: 1 },
                },

                // === Scale / Pop ===
                pop: {
                    "0%": { transform: "scale(0.8)", opacity: 0 },
                    "100%": { transform: "scale(1)", opacity: 1 },
                },
                bounce_in: {
                    "0%": { transform: "scale(0.5)", opacity: 0 },
                    "60%": { transform: "scale(1.1)", opacity: 1 },
                    "100%": { transform: "scale(1)", opacity: 1 },
                },

                // === Wiggles / Shakes ===
                wiggle: {
                    "0%, 100%": { transform: "rotate(-3deg)" },
                    "50%": { transform: "rotate(3deg)" },
                },
                shake: {
                    "0%, 100%": { transform: "translateX(0)" },
                    "20%": { transform: "translateX(-5px)" },
                    "40%": { transform: "translateX(5px)" },
                    "60%": { transform: "translateX(-5px)" },
                    "80%": { transform: "translateX(5px)" },
                },

                // === Rotations ===
                spin_in: {
                    "0%": { transform: "rotate(-180deg)", opacity: 0 },
                    "100%": { transform: "rotate(0)", opacity: 1 },
                },
                flip: {
                    "0%": { transform: "rotateY(90deg)", opacity: 0 },
                    "100%": { transform: "rotateY(0)", opacity: 1 },
                },

                // === Pulse / Heart ===
                heartbeat: {
                    "0%, 100%": { transform: "scale(1)" },
                    "25%": { transform: "scale(1.1)" },
                    "50%": { transform: "scale(0.95)" },
                    "75%": { transform: "scale(1.05)" },
                },

                heartbeat_stop: {
                    "0%, 100%": { transform: "scale(1)" },
                    "13%": { transform: "scale(1.03)" },
                    "26%": { transform: "scale(0.98)" },
                    "39%": { transform: "scale(1.03)" },
                    "52%": { transform: "scale(1)" },
                },

                // === Shimmer (Skeleton loader) ===
                shimmer: {
                    "0%": { backgroundPosition: "-200px 0" },
                    "100%": { backgroundPosition: "200px 0" },
                },

                // Floating (good for icons or avatars)
                float: {
                    "0%, 100%": { transform: "translateY(0)" },
                    "50%": { transform: "translateY(-6px)" },
                },
                // Swing (good for tooltips or hanging items)
                swing: {
                    "20%": { transform: "rotate(15deg)" },
                    "40%": { transform: "rotate(-10deg)" },
                    "60%": { transform: "rotate(5deg)" },
                    "80%": { transform: "rotate(-5deg)" },
                    "100%": { transform: "rotate(0deg)" },
                },
                // Zoom in background (useful for modals)
                zoom_in: {
                    "0%": { transform: "scale(0.9)", opacity: 0 },
                    "100%": { transform: "scale(1)", opacity: 1 },
                },
                // Zoom out
                zoom_out: {
                    "0%": { transform: "scale(1)", opacity: 1 },
                    "100%": { transform: "scale(0.9)", opacity: 0 },
                },

                rotate_quarter_and_pause: {
                    "0%, 100%": { transform: "rotate(180deg)" },
                    "25%": { transform: "rotate(45deg)" },
                    "50%": { transform: "rotate(90deg)" },
                    "75%": { transform: "rotate(135deg)" },
                },

                // === Collapsible (Radix) ===
                collapsible_down: {
                    from: { height: "0" },
                    to: { height: "var(--radix-collapsible-content-height)" },
                },
                collapsible_up: {
                    from: { height: "var(--radix-collapsible-content-height)" },
                    to: { height: "0" },
                },
            },
            animation: {
                fade_in: "fade_in 0.5s ease-in forwards",
                fade_out: "fade_out 0.5s ease-out forwards",
                fade_in_up: "fade_in_up 0.5s ease-out forwards",

                slide_up: "slide_up 0.2s ease-out forwards",
                slide_down: "slide_down 0.4s ease-out forwards",
                slide_in_left: "slide_in_left 0.4s ease-out forwards",
                slide_in_right: "slide_in_right 0.4s ease-out forwards",

                pop: "pop 0.3s ease-out forwards",
                bounce_in: "bounce_in 0.3s ease-out forwards",

                wiggle: "wiggle 0.5s ease-in-out infinite",
                rotate_quarter_and_pause:
                    "rotate_quarter_and_pause 10s steps(4, end) infinite",
                shake: "shake 0.4s ease-in-out",

                spin_in: "spin_in 0.6s ease-out forwards",
                flip: "flip 0.6s ease-out forwards",

                heartbeat: "heartbeat 1.2s ease-in-out infinite",
                heartbeat_stop: "heartbeat_stop 2s ease-in-out infinite",
                shimmer: "shimmer 1.5s linear infinite",

                float: "float 3s ease-in-out infinite",
                swing: "swing 1s ease-in-out",
                zoom_in: "zoom_in 0.4s ease-out forwards",
                zoom_out: "zoom_out 0.4s ease-out forwards",

                collapsible_down:
                    "collapsible_down 0.2s ease-out",
                collapsible_up:
                    "collapsible_up 0.2s ease-out",
            },
        },
    },
    plugins: [
        require("tailwindcss-animate"),
        function ({ addVariant }: { addVariant: Function }) {
            addVariant("child", "& > *");
            addVariant("child-hover", "& > *:hover");
        },
    ],
};
export default config;
