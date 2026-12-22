pragma Singleton
import QtQuick

// Exact 1:1 visual token port from buildslate-de/styles.css & js/state.js (v0.7.41).
// Do NOT change values here without checking side-by-side against v0.7.41.
QtObject {
    id: theme

    // Active theme: "dark" | "midnight" | "black" | "light"
    property string themeName: "dark"

    // Shared accents (verbatim from styles.css)
    readonly property color accent: "#6ee7ff"
    readonly property color accent2: "#a855f7"
    readonly property color focusBorderColor: "#6ee7ff"

    // Semantic status colors (for self-check & honest system feedback)
    readonly property color statusPass: "#34d399"
    readonly property color statusWarn: "#fbbf24"
    readonly property color statusFail: "#f87171"
    readonly property color statusUnsure: "#a855f7"

    // Theme-reactive surface & text tokens (verbatim from styles.css lines 30-53)
    readonly property color base: {
        if (themeName === "midnight") return "#070d22"
        if (themeName === "black") return "#000000"
        if (themeName === "light") return "#eff1f5"
        return "#0c0e14"
    }

    readonly property color panelSolid: {
        if (themeName === "midnight") return "#0d1638"
        if (themeName === "black") return "#0c0c0e"
        if (themeName === "light") return "#f8f9fc"
        return "#131722"
    }

    readonly property color panel: {
        if (themeName === "midnight") return Qt.rgba(11 / 255, 18 / 255, 44 / 255, 0.95)
        if (themeName === "black") return Qt.rgba(12 / 255, 12 / 255, 14 / 255, 0.96)
        if (themeName === "light") return Qt.rgba(248 / 255, 249 / 255, 252 / 255, 0.96)
        return Qt.rgba(18 / 255, 22 / 255, 32 / 255, 0.94)
    }

    readonly property color fg: {
        if (themeName === "midnight") return "#eef2ff"
        if (themeName === "black") return "#ffffff"
        if (themeName === "light") return "#14171f"
        return "#f2f4f8"
    }

    readonly property color fg2: {
        if (themeName === "midnight") return Qt.rgba(220 / 255, 230 / 255, 255 / 255, 0.60)
        if (themeName === "black") return Qt.rgba(1, 1, 1, 0.52)
        if (themeName === "light") return Qt.rgba(20 / 255, 23 / 255, 31 / 255, 0.60)
        return Qt.rgba(242 / 255, 244 / 255, 248 / 255, 0.58)
    }

    readonly property color glass: {
        if (themeName === "midnight") return Qt.rgba(120 / 255, 150 / 255, 255 / 255, 0.10)
        if (themeName === "black") return Qt.rgba(1, 1, 1, 0.07)
        if (themeName === "light") return Qt.rgba(1, 1, 1, 0.66)
        return Qt.rgba(1, 1, 1, 0.08)
    }

    readonly property color glassBorder: {
        if (themeName === "midnight") return Qt.rgba(150 / 255, 175 / 255, 255 / 255, 0.20)
        if (themeName === "black") return Qt.rgba(1, 1, 1, 0.12)
        if (themeName === "light") return Qt.rgba(20 / 255, 23 / 255, 31 / 255, 0.14)
        return Qt.rgba(1, 1, 1, 0.14)
    }

    readonly property color hintBg: {
        if (themeName === "midnight") return Qt.rgba(150 / 255, 175 / 255, 255 / 255, 0.15)
        if (themeName === "black") return Qt.rgba(1, 1, 1, 0.10)
        if (themeName === "light") return Qt.rgba(0, 0, 0, 0.08)
        return Qt.rgba(1, 1, 1, 0.12)
    }

    // Layout & card metrics (verbatim from styles.css lines 8-27)
    readonly property int marginTop: 92
    readonly property int marginLeft: 64
    readonly property int rowSpacing: 34
    readonly property int cardGap: 20
    readonly property int cardRadius: 14
    readonly property int cardHeight: 248
    readonly property real focusScale: 1.09
    readonly property int focusBorderWidth: 3
    readonly property int focusGlow: 28
    readonly property real unfocusedDim: 0.62
    readonly property int glassBlur: 0

    // Typography (verbatim from styles.css & js/state.js DEFAULT_HUD)
    readonly property string fontMain: "sans-serif"
    readonly property int fontWeight: Font.DemiBold // 600
    readonly property int hudTopbarFontSize: 15
    readonly property int hudClockFontSize: 19
    readonly property int hudHeroInfoFontSize: 54
    readonly property int hudDockFontSize: 13

    // Quick Guide bar dimensions (verbatim from v0.7.41 slider)
    readonly property int guideWidthMin: 240
    readonly property int guideWidthMax: 760
    readonly property int guideWidthStep: 20
    readonly property int guideWidthDefault: 380
    readonly property int guideSlideDurationMs: 250

    function statusColor(status) {
        if (status === "PASS") return statusPass
        if (status === "WARN") return statusWarn
        if (status === "FAIL") return statusFail
        return statusUnsure
    }
}
