pragma Singleton
import QtQuick

QtObject {
    id: theme

    property string themeName: "dark"
    readonly property bool isLight: themeName === "light"

    // Live user-customizable tokens (synced from bridge.uiTokens)
    property color accent: "#6ee7ff"
    property color accent2: "#a855f7"
    property color focusBorderColor: "#6ee7ff"
    property int cardHeight: 344
    property int cardGap: 28
    property int cardRadius: 16
    property real focusScale: 1.15
    property int focusBorderWidth: 3
    property int focusGlow: 36
    property real unfocusedDim: 0.62
    property real bgDim: 0.48
    property bool showClock: true
    property bool showDate: true
    property bool showStatusIcons: true
    property bool playtimeOnCards: true
    property bool showHeroMeta: true
    property string perfHudPosition: "top-right"
    property int perfHudLevel: 2

    function applyUiTokens(t) {
        if (!t) return
        if (t.theme) themeName = String(t.theme)
        if (t.accentColor) accent = t.accentColor
        if (t.highlightColor) accent2 = t.highlightColor
        if (t.focusBorderColor) focusBorderColor = t.focusBorderColor
        else if (t.accentColor) focusBorderColor = t.accentColor
        if (t.cardBaseHeight !== undefined) cardHeight = Number(t.cardBaseHeight) || 344
        if (t.cardGap !== undefined) cardGap = Number(t.cardGap) || 28
        if (t.cardRadius !== undefined) cardRadius = Number(t.cardRadius)
        if (t.focusScale !== undefined) focusScale = Number(t.focusScale) || 1.15
        if (t.focusBorderThickness !== undefined) focusBorderWidth = Number(t.focusBorderThickness) || 3
        if (t.focusGlow !== undefined) focusGlow = Number(t.focusGlow)
        if (t.unfocusedDim !== undefined) unfocusedDim = Number(t.unfocusedDim)
        if (t.bgDim !== undefined) bgDim = Number(t.bgDim)
        if (t.showClock !== undefined) showClock = Boolean(t.showClock)
        if (t.showDate !== undefined) showDate = Boolean(t.showDate)
        if (t.showStatusIcons !== undefined) showStatusIcons = Boolean(t.showStatusIcons)
        if (t.playtimeOnCards !== undefined) playtimeOnCards = Boolean(t.playtimeOnCards)
        if (t.showHeroMeta !== undefined) showHeroMeta = Boolean(t.showHeroMeta)
        if (t.perfHudPosition) perfHudPosition = String(t.perfHudPosition)
        if (t.perfHudLevel !== undefined) perfHudLevel = Number(t.perfHudLevel) || 2
    }

    // Exact CSS color-mix(in srgb, c1 w1, c2 (1-w1)) helper
    function mixColor(c1, c2, w1, outAlpha) {
        var a = Qt.color(c1)
        var b = Qt.color(c2)
        var t = Math.max(0, Math.min(1, w1))
        var inv = 1.0 - t
        var alpha = outAlpha !== undefined ? outAlpha : (a.a * t + b.a * inv)
        return Qt.rgba(a.r * t + b.r * inv, a.g * t + b.g * inv, a.b * t + b.b * inv, alpha)
    }

    function withAlpha(c, a) {
        var col = Qt.color(c)
        return Qt.rgba(col.r, col.g, col.b, Math.max(0, Math.min(1, a)))
    }

    // Base palette locked 1:1 to buildslate-de/styles.css lines 30-53
    readonly property color base: themeName === "light" ? "#eff1f5"
                                : themeName === "midnight" ? "#070d22"
                                : themeName === "black" ? "#000000"
                                : "#0c0e14"

    readonly property color bg2: themeName === "light" ? "#e4e9f2"
                               : themeName === "midnight" ? "#0b142c"
                               : themeName === "black" ? "#08080a"
                               : "#111622"

    readonly property color fg: themeName === "light" ? "#14171f"
                              : themeName === "midnight" ? "#eef2ff"
                              : themeName === "black" ? "#ffffff"
                              : "#f2f4f8"

    readonly property color fg2: themeName === "light" ? Qt.rgba(20/255, 23/255, 31/255, 0.60)
                               : themeName === "midnight" ? Qt.rgba(220/255, 230/255, 255/255, 0.60)
                               : themeName === "black" ? Qt.rgba(1, 1, 1, 0.52)
                               : Qt.rgba(242/255, 244/255, 248/255, 0.58)

    readonly property color glass: themeName === "light" ? Qt.rgba(1, 1, 1, 0.66)
                                 : themeName === "midnight" ? Qt.rgba(120/255, 150/255, 255/255, 0.10)
                                 : themeName === "black" ? Qt.rgba(1, 1, 1, 0.07)
                                 : Qt.rgba(1, 1, 1, 0.08)

    readonly property color glassHover: isLight ? Qt.rgba(0, 0, 0, 0.09) : Qt.rgba(1, 1, 1, 0.14)

    readonly property color glassBorder: themeName === "light" ? Qt.rgba(20/255, 23/255, 31/255, 0.14)
                                       : themeName === "midnight" ? Qt.rgba(150/255, 175/255, 255/255, 0.20)
                                       : themeName === "black" ? Qt.rgba(1, 1, 1, 0.12)
                                       : Qt.rgba(1, 1, 1, 0.14)

    readonly property color panel: themeName === "light" ? Qt.rgba(248/255, 249/255, 252/255, 0.96)
                                 : themeName === "midnight" ? Qt.rgba(11/255, 18/255, 44/255, 0.95)
                                 : themeName === "black" ? Qt.rgba(12/255, 12/255, 14/255, 0.96)
                                 : Qt.rgba(18/255, 22/255, 32/255, 0.94)

    readonly property color panelSolid: themeName === "light" ? "#f8f9fc"
                                      : themeName === "midnight" ? "#0d1638"
                                      : themeName === "black" ? "#0c0c0e"
                                      : "#131722"

    // Exact two-tone Settings 2 surface tokens matching Web UI screenshot
    readonly property color s2MainBg: themeName === "light" ? "#f8f9fc"
                                    : themeName === "midnight" ? "#0d1638"
                                    : themeName === "black" ? "#0c0c0e"
                                    : "#121621"
    readonly property color s2SidebarBg: themeName === "light" ? "#e8ecf4"
                                       : themeName === "midnight" ? "#09112b"
                                       : themeName === "black" ? "#070709"
                                       : "#0c0f18"
    readonly property color s2CardBg: themeName === "light" ? Qt.rgba(15/255, 23/255, 42/255, 0.04)
                                    : Qt.rgba(1, 1, 1, 0.042)
    readonly property color s2CardBorder: themeName === "light" ? Qt.rgba(20/255, 23/255, 31/255, 0.13)
                                        : Qt.rgba(1, 1, 1, 0.10)

    // Exact styles.css TopBar / Dock / Focus colors
    readonly property color chipBg: isLight ? Qt.rgba(1, 1, 1, 0.82) : Qt.rgba(14/255, 21/255, 40/255, 0.76)
    readonly property color chipBorder: isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.14) : Qt.rgba(120/255, 148/255, 210/255, 0.30)
    readonly property color chipText: isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.84) : Qt.rgba(226/255, 232/255, 240/255, 0.82)
    readonly property color chipGradStart: accent === "#6ee7ff" ? "#74e3ff" : accent
    readonly property color chipGradMid: accent === "#6ee7ff" && accent2 === "#a855f7" ? "#8a9dfb" : mixColor(accent, accent2, 0.48, 1.0)
    readonly property color chipGradEnd: accent2

    readonly property color topBtnBg: isLight ? Qt.rgba(1, 1, 1, 0.82) : Qt.rgba(16/255, 24/255, 46/255, 0.78)
    readonly property color statusBtnBg: isLight ? Qt.rgba(1, 1, 1, 0.82) : Qt.rgba(16/255, 24/255, 46/255, 0.76)
    readonly property color statusActiveBg: isLight ? Qt.rgba(14/255, 165/255, 233/255, 0.14) : Qt.rgba(56/255, 189/255, 248/255, 0.14)
    readonly property color statusActiveBorder: isLight ? Qt.rgba(14/255, 165/255, 233/255, 0.42) : Qt.rgba(110/255, 231/255, 255/255, 0.36)

    readonly property color focusGapRing: isLight ? "#e2e8f0" : "#080d1a"
    readonly property color focusKeyRing: mixColor(accent2, accent, 0.68, 1.0)
    readonly property color focusKeyGlow: withAlpha(accent2, 0.48)
    readonly property color cardGlowColor: mixColor(accent2, accent, 0.32, 1.0)
    readonly property color guideEdgeColor: mixColor(accent2, accent, 0.60, 1.0)

    readonly property color dockBg: isLight ? Qt.rgba(255/255, 255/255, 255/255, 0.84) : Qt.rgba(14/255, 22/255, 44/255, 0.78)
    readonly property color dockBorder: isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.14) : Qt.rgba(105/255, 140/255, 215/255, 0.32)
    readonly property color dockSep: isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.16) : Qt.rgba(148/255, 175/255, 230/255, 0.24)
    readonly property color dockToolTop: isLight ? Qt.rgba(241/255, 245/255, 249/255, 0.95) : Qt.rgba(35/255, 53/255, 94/255, 0.92)
    readonly property color dockToolBottom: isLight ? Qt.rgba(226/255, 232/255, 240/255, 0.95) : Qt.rgba(36/255, 42/255, 86/255, 0.92)
    readonly property color dockToolBorder: isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.16) : Qt.rgba(110/255, 145/255, 220/255, 0.38)

    readonly property color dimOverlay: isLight ? Qt.rgba(30/255, 36/255, 60/255, 0.24) : Qt.rgba(4/255, 7/255, 16/255, 0.50)

    readonly property color accentText: "#090c12"
    readonly property color ok: "#4ade80"
    readonly property color warn: "#facc15"
    readonly property color danger: "#f87171"
    readonly property color dangerStrong: "#ef4444"
    readonly property color starGold: "#fbbf24"
    readonly property color dateTextColor: isLight ? Qt.rgba(51/255, 65/255, 85/255, 0.82) : Qt.rgba(203/255, 213/255, 225/255, 0.78)

    readonly property color statusPass: "#4ade80"
    readonly property color statusWarn: "#facc15"
    readonly property color statusFail: "#f87171"
    readonly property color statusUnsure: "#94a3b8"

    function statusColor(status) {
        var s = String(status || "").toUpperCase()
        if (s === "PASS") return statusPass
        if (s === "WARN") return statusWarn
        if (s === "FAIL") return statusFail
        return statusUnsure
    }

    // Exact styles.css + js/state.js layout/HUD constants
    readonly property int marginTop: 92
    readonly property int marginLeft: 64
    readonly property int rowSpacing: 34
    readonly property int glassBlur: 0
    readonly property int hudTopbarFontSize: 15
    readonly property int hudClockFontSize: 19
    readonly property int hudHeroInfoFontSize: 54
    readonly property int hudDockFontSize: 13
    readonly property int guideWidthMin: 240
    readonly property int guideWidthMax: 760
    readonly property int guideWidthStep: 20
    readonly property int guideWidthDefault: 380

    readonly property string fontFamily: "system-ui, Segoe UI, Inter, Noto Sans, sans-serif"
    readonly property string fontMain: fontFamily
    readonly property int fontWeight: Font.DemiBold
}
