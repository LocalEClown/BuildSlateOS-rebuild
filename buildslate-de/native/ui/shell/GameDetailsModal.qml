import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 visual port of Web UI Game Details Modal (.gd-sheet, styles.css lines 1126-1430)
// Matches user screenshot: hero art + subtle emblem, top-left logo, top-right source pill + circular X,
// cyan genre/players line, description, muted release/developer line, and bottom glass action bar with
// Cyan-Violet Play button, 5 uppercase stats, and 6 square-rounded icon buttons (Gear, Power, Speaker, Star, Pin, Trash).
Item {
    id: detailsModal
    property bool open: false
    property var itemData: ({})
    property var extraInfo: ({})
    property bool musicEnabled: true
    property bool confirmUninstallOpen: false
    property int focusedBtn: 0 // 0=Play, 1=Options, 2=Stop, 3=Music, 4=Favorite, 5=Pin, 6=Uninstall, 7=Close
    property real uiScale: 1.0

    signal closeRequested()
    signal playRequested(string itemId)
    signal refreshMetaRequested(string itemId)
    signal stopRunningRequested(string itemId, string title)
    signal toggleMusicRequested()
    signal toggleFavoriteRequested(string itemId)
    signal togglePinRequested(string itemId)
    signal uninstallRequested(string itemId)
    signal sfxMove()
    signal sfxConfirm()

    readonly property bool isRunning: Boolean(itemData.running)
    readonly property bool isFav: Boolean(itemData.favorite)
    readonly property bool isPinned: Boolean(itemData.pinned)

    readonly property string playtimeDisplay: {
        var mins = Number(itemData.playtimeMinutes || 0)
        if (mins > 0) {
            var h = Math.floor(mins / 60)
            var m = mins % 60
            if (h > 0 && m > 0) return h + "h " + m + "m"
            if (h > 0) return h + "h"
            return m + "m"
        }
        return itemData.playtime ? String(itemData.playtime) : "--"
    }

    readonly property string categoryLabel: {
        var t = String(itemData.type || "game").toLowerCase()
        return t === "app" ? "App" : "Game"
    }

    readonly property string sourceLabel: String(itemData.source || categoryLabel)

    readonly property string genrePlayersLine: {
        var parts = []
        var genres = extraInfo && extraInfo.genres ? extraInfo.genres : itemData.genres
        if (Array.isArray(genres) && genres.length > 0) {
            parts.push(genres.slice(0, 3).join(" / "))
        } else if (typeof genres === "string" && genres.trim().length > 0) {
            parts.push(genres.trim())
        }
        var pNow = Number((extraInfo && extraInfo.playersNow) || itemData.playersNow || 0)
        if (pNow > 0) {
            parts.push(pNow.toLocaleString() + " playing now")
        }
        if (parts.length === 0) {
            if (isRunning) parts.push("Running now")
            else parts.push(sourceLabel + " Library")
            if (isFav) parts.push("Favorite")
        }
        return parts.join("  ·  ")
    }

    readonly property string descriptionText: {
        var d = String((extraInfo && extraInfo.description) || itemData.description || "").trim()
        return d.length > 0 ? d : "Launch directly from BuildSlateOS with full controller and Quick Guide support."
    }

    readonly property string releaseDevLine: {
        var parts = []
        var rel = String((extraInfo && extraInfo.releaseDate) || itemData.releaseDate || "").trim()
        var dev = String((extraInfo && extraInfo.developer) || itemData.developer || "").trim()
        if (rel.length > 0) parts.push("Released " + rel)
        if (dev.length > 0) parts.push(dev)
        if (parts.length === 0 && itemData.execPath) {
            parts.push(String(itemData.execPath))
        }
        return parts.join("  ·  ")
    }

    readonly property string hltbMain: String((extraInfo && extraInfo.hltbMain) || itemData.hltbMain || "")
    readonly property string hltbExtra: String((extraInfo && extraInfo.hltbExtra) || itemData.hltbExtra || "")
    readonly property string hltbComp: String((extraInfo && extraInfo.hltbComp) || itemData.hltbComp || "")

    function moveFocus(delta) {
        if (confirmUninstallOpen) {
            focusedBtn = (focusedBtn === 0) ? 1 : 0
            sfxMove()
            return
        }
        focusedBtn = (focusedBtn + delta + 8) % 8
        sfxMove()
    }

    function handleBack() {
        if (confirmUninstallOpen) {
            confirmUninstallOpen = false
            focusedBtn = 6
            return
        }
        closeRequested()
    }

    function triggerFocused() {
        var iid = String(itemData.id || "")
        if (confirmUninstallOpen) {
            if (focusedBtn === 1) {
                confirmUninstallOpen = false
                uninstallRequested(iid)
            } else {
                confirmUninstallOpen = false
                focusedBtn = 6
            }
            return
        }
        sfxConfirm()
        if (focusedBtn === 0) playRequested(iid)
        else if (focusedBtn === 1) refreshMetaRequested(iid)
        else if (focusedBtn === 2) {
            if (isRunning) stopRunningRequested(iid, String(itemData.title || ""))
        } else if (focusedBtn === 3) toggleMusicRequested()
        else if (focusedBtn === 4) toggleFavoriteRequested(iid)
        else if (focusedBtn === 5) togglePinRequested(iid)
        else if (focusedBtn === 6) {
            confirmUninstallOpen = true
            focusedBtn = 0
        } else closeRequested()
    }

    onOpenChanged: {
        if (open) {
            confirmUninstallOpen = false
            focusedBtn = 0
        }
    }

    anchors.fill: parent
    visible: open || opacity > 0.01
    opacity: open ? 1.0 : 0.0
    z: 92

    Behavior on opacity { NumberAnimation { duration: 200; easing.type: Easing.OutCubic } }

    // Modal Dim Backdrop
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(4/255, 5/255, 10/255, 0.72)
        MouseArea {
            anchors.fill: parent
            enabled: detailsModal.open
            onClicked: detailsModal.closeRequested()
        }
    }

    // .gd-sheet
    Rectangle {
        id: sheet
        anchors.centerIn: parent
        width: Math.min(Math.round(1240 * detailsModal.uiScale), Math.round(parent.width * 0.90))
        height: Math.min(Math.round(700 * detailsModal.uiScale), Math.round(parent.height * 0.86))
        radius: Math.round(26 * detailsModal.uiScale)
        color: Theme.isLight ? Theme.panelSolid : "#0f1019"
        border.width: 1
        border.color: Theme.isLight ? Theme.glassBorder : Qt.rgba(1, 1, 1, 0.13)
        clip: true
        scale: detailsModal.open ? 1.0 : 0.96
        Behavior on scale { NumberAnimation { duration: 220; easing.type: Easing.OutCubic } }

        MouseArea { anchors.fill: parent }

        // Background Hero Artwork Layer spanning entire sheet (exact screenshot look)
        Item {
            anchors.fill: parent

            // Ambient colored wash top-right
            Rectangle {
                anchors.fill: parent
                color: Theme.mixColor(detailsModal.itemData.color || "#3b1d36", sheet.color, 0.36, 1.0)
            }

            Image {
                id: heroArt
                anchors.fill: parent
                source: String(detailsModal.itemData.heroUrl || detailsModal.itemData.gridUrl || "")
                fillMode: Image.PreserveAspectCrop
                asynchronous: true
                smooth: true
                opacity: status === Image.Ready ? 0.85 : 0.0
            }

            // Subtle geometric ambient rings in upper-right when hero art is absent (matches screenshot aesthetic)
            Canvas {
                anchors.fill: parent
                visible: heroArt.status !== Image.Ready
                onPaint: {
                    var ctx = getContext("2d")
                    ctx.reset()
                    var cx = width * 0.67
                    var cy = height * 0.24
                    var r1 = Math.min(width, height) * 0.34
                    ctx.strokeStyle = "rgba(255,255,255,0.045)"
                    ctx.lineWidth = 1.5
                    ctx.beginPath()
                    ctx.arc(cx, cy, r1, 0, Math.PI * 2)
                    ctx.stroke()
                    ctx.beginPath()
                    ctx.arc(cx, cy, r1 * 0.72, 0, Math.PI * 2)
                    ctx.stroke()
                    ctx.beginPath()
                    ctx.moveTo(cx, cy - r1 * 0.56)
                    ctx.lineTo(cx + r1 * 0.42, cy)
                    ctx.lineTo(cx, cy + r1 * 0.56)
                    ctx.lineTo(cx - r1 * 0.42, cy)
                    ctx.closePath()
                    ctx.stroke()
                }
            }

            // Vertical gradient fade into dark lower card surface
            Rectangle {
                anchors.fill: parent
                gradient: Gradient {
                    GradientStop { position: 0.0; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.16) : Qt.rgba(10/255, 11/255, 20/255, 0.24) }
                    GradientStop { position: 0.52; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.62) : Qt.rgba(14/255, 15/255, 25/255, 0.66) }
                    GradientStop { position: 0.82; color: Theme.isLight ? Theme.panelSolid : Qt.rgba(15/255, 16/255, 25/255, 0.95) }
                    GradientStop { position: 1.0; color: sheet.color }
                }
            }
            // Horizontal left-to-right scrim for crisp readability of logo & copy
            Rectangle {
                anchors.fill: parent
                gradient: Gradient {
                    orientation: Gradient.Horizontal
                    GradientStop { position: 0.0; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.88) : Qt.rgba(11/255, 12/255, 20/255, 0.90) }
                    GradientStop { position: 0.54; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.42) : Qt.rgba(11/255, 12/255, 20/255, 0.44) }
                    GradientStop { position: 1.0; color: Qt.rgba(11/255, 12/255, 20/255, 0.14) }
                }
            }
        }

        ColumnLayout {
            anchors.fill: parent
            anchors.leftMargin: Math.round(34 * detailsModal.uiScale)
            anchors.rightMargin: Math.round(34 * detailsModal.uiScale)
            anchors.topMargin: Math.round(28 * detailsModal.uiScale)
            anchors.bottomMargin: Math.round(28 * detailsModal.uiScale)
            spacing: Math.round(18 * detailsModal.uiScale)

            // ==================== TOP BAR: Logo (Left) + Source Pill & Circular Close (Right) ====================
            RowLayout {
                Layout.fillWidth: true
                spacing: Math.round(16 * detailsModal.uiScale)

                Item {
                    Layout.fillWidth: true
                    Layout.preferredHeight: Math.round(88 * detailsModal.uiScale)

                    Image {
                        id: gdLogo
                        anchors.left: parent.left
                        anchors.verticalCenter: parent.verticalCenter
                        width: Math.min(parent.width, Math.round(360 * detailsModal.uiScale))
                        height: Math.round(84 * detailsModal.uiScale)
                        source: String(detailsModal.itemData.logoUrl || "")
                        fillMode: Image.PreserveAspectFit
                        horizontalAlignment: Image.AlignLeft
                        asynchronous: true
                        smooth: true
                    }

                    Text {
                        visible: gdLogo.status !== Image.Ready
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.verticalCenter: parent.verticalCenter
                        text: String(detailsModal.itemData.title || "")
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(40 * detailsModal.uiScale)
                        font.weight: Font.ExtraBold
                        font.letterSpacing: -0.9
                        elide: Text.ElideRight
                    }
                }

                // .gd-source-tag pill ("Steam")
                Rectangle {
                    Layout.preferredWidth: Math.round(srcLbl.implicitWidth + 30 * detailsModal.uiScale)
                    Layout.preferredHeight: Math.round(34 * detailsModal.uiScale)
                    Layout.alignment: Qt.AlignTop
                    radius: height / 2
                    color: Theme.isLight ? Qt.rgba(1, 1, 1, 0.86) : Qt.rgba(16/255, 20/255, 30/255, 0.88)
                    border.width: 1
                    border.color: Theme.isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.14) : Qt.rgba(1, 1, 1, 0.16)

                    Text {
                        id: srcLbl
                        anchors.centerIn: parent
                        text: detailsModal.sourceLabel
                        color: Theme.isLight ? "#0f172a" : "#f8fafc"
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(13 * detailsModal.uiScale)
                        font.weight: Font.DemiBold
                    }
                }

                // Circular Close button (×)
                Rectangle {
                    readonly property bool isCloseFoc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 7
                    Layout.preferredWidth: Math.round(42 * detailsModal.uiScale)
                    Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                    Layout.alignment: Qt.AlignTop
                    radius: width / 2
                    color: isCloseFoc ? Theme.accent : (closeMa.containsMouse ? Theme.glassHover : Qt.rgba(1, 1, 1, Theme.isLight ? 0.55 : 0.08))
                    border.width: isCloseFoc ? 0 : 1
                    border.color: Theme.glassBorder

                    VectorIcon {
                        anchors.centerIn: parent
                        width: Math.round(18 * detailsModal.uiScale)
                        height: width
                        iconName: "close"
                        color: parent.isCloseFoc ? Theme.accentText : Theme.fg
                    }

                    MouseArea {
                        id: closeMa
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onEntered: detailsModal.focusedBtn = 7
                        onClicked: detailsModal.closeRequested()
                    }
                }
            }

            // Flexible breathing room for hero artwork
            Item { Layout.fillHeight: true }

            // ==================== MIDDLE METADATA: Cyan Genres/Players + Description + Release/Dev ====================
            ColumnLayout {
                Layout.fillWidth: true
                Layout.maximumWidth: Math.round(740 * detailsModal.uiScale)
                spacing: Math.round(10 * detailsModal.uiScale)

                Text {
                    Layout.fillWidth: true
                    text: detailsModal.genrePlayersLine
                    color: Theme.accent
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(14.5 * detailsModal.uiScale)
                    font.weight: Font.DemiBold
                    elide: Text.ElideRight
                }

                Text {
                    Layout.fillWidth: true
                    text: detailsModal.descriptionText
                    color: Theme.fg
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(15.5 * detailsModal.uiScale)
                    font.weight: Font.DemiBold
                    lineHeight: 1.45
                    wrapMode: Text.WordWrap
                    maximumLineCount: 3
                    elide: Text.ElideRight
                }

                Text {
                    visible: detailsModal.releaseDevLine.length > 0
                    Layout.fillWidth: true
                    text: detailsModal.releaseDevLine
                    color: Theme.fg2
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(13.5 * detailsModal.uiScale)
                    font.weight: Font.Medium
                    elide: Text.ElideRight
                }
            }

            // Optional inline Uninstall Confirmation Bar (safe, zero window.confirm)
            Rectangle {
                visible: detailsModal.confirmUninstallOpen
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(62 * detailsModal.uiScale)
                radius: Math.round(16 * detailsModal.uiScale)
                color: Qt.rgba(239/255, 68/255, 68/255, 0.16)
                border.width: 1
                border.color: Qt.rgba(248/255, 113/255, 113/255, 0.55)

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(18 * detailsModal.uiScale)
                    anchors.rightMargin: Math.round(18 * detailsModal.uiScale)
                    spacing: Math.round(12 * detailsModal.uiScale)

                    Text {
                        Layout.fillWidth: true
                        text: "Remove or uninstall \"" + String(detailsModal.itemData.title || "") + "\"?"
                        color: "#fecaca"
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(14 * detailsModal.uiScale)
                        font.weight: Font.Bold
                        elide: Text.ElideRight
                    }

                    Rectangle {
                        Layout.preferredWidth: Math.round(108 * detailsModal.uiScale)
                        Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)
                        radius: Math.round(10 * detailsModal.uiScale)
                        color: Theme.glass
                        border.width: detailsModal.focusedBtn === 0 ? 2 : 1
                        border.color: detailsModal.focusedBtn === 0 ? Theme.accent : Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: "Cancel"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(13 * detailsModal.uiScale)
                            font.weight: Font.DemiBold
                        }
                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: {
                                detailsModal.confirmUninstallOpen = false
                                detailsModal.focusedBtn = 6
                            }
                        }
                    }

                    Rectangle {
                        Layout.preferredWidth: Math.round(132 * detailsModal.uiScale)
                        Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)
                        radius: Math.round(10 * detailsModal.uiScale)
                        color: "#ef4444"
                        border.width: detailsModal.focusedBtn === 1 ? 2 : 0
                        border.color: "#ffffff"

                        Text {
                            anchors.centerIn: parent
                            text: "Uninstall"
                            color: "#ffffff"
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(13 * detailsModal.uiScale)
                            font.weight: Font.Bold
                        }
                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: {
                                detailsModal.confirmUninstallOpen = false
                                detailsModal.uninstallRequested(String(detailsModal.itemData.id || ""))
                            }
                        }
                    }
                }
            }

            // ==================== BOTTOM TRANSLUCENT ACTION BAR (.gd-bar) ====================
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(118 * detailsModal.uiScale)
                radius: Math.round(18 * detailsModal.uiScale)
                color: Theme.isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.04) : Qt.rgba(1, 1, 1, 0.035)
                border.width: 1
                border.color: Theme.isLight ? Theme.glassBorder : Qt.rgba(1, 1, 1, 0.095)

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(20 * detailsModal.uiScale)
                    anchors.rightMargin: Math.round(20 * detailsModal.uiScale)
                    anchors.topMargin: Math.round(14 * detailsModal.uiScale)
                    anchors.bottomMargin: Math.round(14 * detailsModal.uiScale)
                    spacing: Math.round(22 * detailsModal.uiScale)

                    // 1) Primary Cyan-to-Violet Gradient Play Button (.gd-play-btn) with double focus ring
                    Item {
                        readonly property bool isPlayFoc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 0
                        Layout.preferredWidth: Math.round(166 * detailsModal.uiScale)
                        Layout.preferredHeight: Math.round(52 * detailsModal.uiScale)

                        // Soft outer glow + crisp focus outline ring matching screenshot
                        Rectangle {
                            visible: parent.isPlayFoc
                            anchors.fill: parent
                            anchors.margins: -Math.round(5 * detailsModal.uiScale)
                            radius: Math.round(16 * detailsModal.uiScale)
                            color: "transparent"
                            border.width: Math.max(2, Math.round(2.5 * detailsModal.uiScale))
                            border.color: Theme.mixColor(Theme.accent2, Theme.accent, 0.55, 0.92)
                        }
                        Rectangle {
                            visible: parent.isPlayFoc
                            anchors.fill: parent
                            anchors.margins: -Math.round(10 * detailsModal.uiScale)
                            radius: Math.round(20 * detailsModal.uiScale)
                            color: Theme.withAlpha(Theme.accent2, 0.16)
                        }

                        Rectangle {
                            anchors.fill: parent
                            radius: Math.round(13 * detailsModal.uiScale)
                            gradient: Gradient {
                                orientation: Gradient.Horizontal
                                GradientStop { position: 0.0; color: "#8be7ff" }
                                GradientStop { position: 0.52; color: "#98a9fc" }
                                GradientStop { position: 1.0; color: Theme.accent2 }
                            }

                            Row {
                                anchors.centerIn: parent
                                spacing: Math.round(8 * detailsModal.uiScale)

                                VectorIcon {
                                    anchors.verticalCenter: parent.verticalCenter
                                    width: Math.round(17 * detailsModal.uiScale)
                                    height: width
                                    iconName: "play"
                                    color: "#090c12"
                                }

                                Text {
                                    anchors.verticalCenter: parent.verticalCenter
                                    text: detailsModal.isRunning ? "Resume" : "Play"
                                    color: "#090c12"
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(16.5 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                }
                            }

                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onEntered: detailsModal.focusedBtn = 0
                                onClicked: detailsModal.playRequested(String(detailsModal.itemData.id || ""))
                            }
                        }
                    }

                    // 2) Middle Stats Grid (TOTAL PLAYTIME · SOURCE, CATEGORY, MAIN STORY, MAIN + EXTRAS, COMPLETIONIST)
                    GridLayout {
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        columns: 4
                        columnSpacing: Math.round(24 * detailsModal.uiScale)
                        rowSpacing: Math.round(10 * detailsModal.uiScale)

                        // Stat 1: TOTAL PLAYTIME
                        Column {
                            spacing: Math.round(3 * detailsModal.uiScale)
                            Text {
                                text: "TOTAL PLAYTIME · " + detailsModal.sourceLabel.toUpperCase()
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(10.5 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.7
                            }
                            Text {
                                text: detailsModal.playtimeDisplay
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(15 * detailsModal.uiScale)
                                font.weight: Font.Bold
                            }
                        }

                        // Stat 2: CATEGORY
                        Column {
                            spacing: Math.round(3 * detailsModal.uiScale)
                            Text {
                                text: "CATEGORY"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(10.5 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.7
                            }
                            Text {
                                text: detailsModal.categoryLabel
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(15 * detailsModal.uiScale)
                                font.weight: Font.Bold
                            }
                        }

                        // Stat 3: MAIN STORY
                        Column {
                            visible: detailsModal.hltbMain.length > 0
                            spacing: Math.round(3 * detailsModal.uiScale)
                            Text {
                                text: "MAIN STORY"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(10.5 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.7
                            }
                            Text {
                                text: detailsModal.hltbMain
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(15 * detailsModal.uiScale)
                                font.weight: Font.Bold
                            }
                        }

                        // Stat 4: MAIN + EXTRAS
                        Column {
                            visible: detailsModal.hltbExtra.length > 0
                            spacing: Math.round(3 * detailsModal.uiScale)
                            Text {
                                text: "MAIN + EXTRAS"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(10.5 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.7
                            }
                            Text {
                                text: detailsModal.hltbExtra
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(15 * detailsModal.uiScale)
                                font.weight: Font.Bold
                            }
                        }

                        // Stat 5: COMPLETIONIST
                        Column {
                            visible: detailsModal.hltbComp.length > 0
                            spacing: Math.round(3 * detailsModal.uiScale)
                            Text {
                                text: "COMPLETIONIST"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(10.5 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.7
                            }
                            Text {
                                text: detailsModal.hltbComp
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(15 * detailsModal.uiScale)
                                font.weight: Font.Bold
                            }
                        }
                    }

                    // 3) Right 6 Square-Rounded Action Buttons (Gear, Power, Speaker, Star, Pin, Trash)
                    Row {
                        spacing: Math.round(10 * detailsModal.uiScale)
                        Layout.alignment: Qt.AlignVCenter

                        // Button 1: Options / Refresh Metadata (Gear)
                        Rectangle {
                            readonly property bool foc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 1
                            width: Math.round(44 * detailsModal.uiScale)
                            height: width
                            radius: Math.round(12 * detailsModal.uiScale)
                            color: foc ? Theme.accent : Theme.glass
                            border.width: foc ? 0 : 1
                            border.color: Theme.glassBorder

                            VectorIcon {
                                anchors.centerIn: parent
                                width: Math.round(19 * detailsModal.uiScale)
                                height: width
                                iconName: "gear"
                                color: parent.foc ? Theme.accentText : Theme.fg
                                accentColor: parent.foc ? Theme.accentText : Theme.fg
                            }
                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onEntered: detailsModal.focusedBtn = 1
                                onClicked: detailsModal.refreshMetaRequested(String(detailsModal.itemData.id || ""))
                            }
                        }

                        // Button 2: Power / Force Stop
                        Rectangle {
                            readonly property bool foc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 2
                            width: Math.round(44 * detailsModal.uiScale)
                            height: width
                            radius: Math.round(12 * detailsModal.uiScale)
                            opacity: detailsModal.isRunning ? 1.0 : 0.48
                            color: detailsModal.isRunning
                                   ? Qt.rgba(239/255, 68/255, 68/255, foc ? 0.40 : 0.26)
                                   : (foc ? Theme.glassHover : Theme.glass)
                            border.width: foc ? 2 : 1
                            border.color: detailsModal.isRunning
                                          ? "#f87171"
                                          : (foc ? Theme.accent : Theme.glassBorder)

                            VectorIcon {
                                anchors.centerIn: parent
                                width: Math.round(19 * detailsModal.uiScale)
                                height: width
                                iconName: "power"
                                color: detailsModal.isRunning ? "#f87171" : Theme.fg2
                            }
                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: detailsModal.isRunning ? Qt.PointingHandCursor : Qt.ArrowCursor
                                onEntered: detailsModal.focusedBtn = 2
                                onClicked: {
                                    if (detailsModal.isRunning) {
                                        detailsModal.stopRunningRequested(String(detailsModal.itemData.id || ""), String(detailsModal.itemData.title || ""))
                                    }
                                }
                            }
                        }

                        // Button 3: Speaker / Theme Music Toggle (emerald green when on, red when muted)
                        Rectangle {
                            readonly property bool foc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 3
                            width: Math.round(44 * detailsModal.uiScale)
                            height: width
                            radius: Math.round(12 * detailsModal.uiScale)
                            color: detailsModal.musicEnabled
                                   ? Qt.rgba(16/255, 185/255, 129/255, foc ? 0.34 : 0.22)
                                   : Qt.rgba(239/255, 68/255, 68/255, foc ? 0.34 : 0.22)
                            border.width: foc ? 2 : 1
                            border.color: detailsModal.musicEnabled
                                          ? Qt.rgba(52/255, 211/255, 153/255, foc ? 1.0 : 0.72)
                                          : Qt.rgba(248/255, 113/255, 113/255, foc ? 1.0 : 0.72)

                            VectorIcon {
                                anchors.centerIn: parent
                                width: Math.round(19 * detailsModal.uiScale)
                                height: width
                                iconName: detailsModal.musicEnabled ? "volume" : "volume_mute"
                                color: detailsModal.musicEnabled ? "#34d399" : "#f87171"
                            }
                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onEntered: detailsModal.focusedBtn = 3
                                onClicked: detailsModal.toggleMusicRequested()
                            }
                        }

                        // Button 4: Favorite Star
                        Rectangle {
                            readonly property bool foc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 4
                            width: Math.round(44 * detailsModal.uiScale)
                            height: width
                            radius: Math.round(12 * detailsModal.uiScale)
                            color: foc ? Theme.withAlpha(Theme.accent, 0.22) : Theme.glass
                            border.width: foc ? 2 : 1
                            border.color: foc ? Theme.accent : (detailsModal.isFav ? Qt.rgba(251/255, 191/255, 36/255, 0.58) : Theme.glassBorder)

                            VectorIcon {
                                anchors.centerIn: parent
                                width: Math.round(19 * detailsModal.uiScale)
                                height: width
                                iconName: detailsModal.isFav ? "star_filled" : "star"
                                color: detailsModal.isFav ? Theme.starGold : Theme.fg
                            }
                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onEntered: detailsModal.focusedBtn = 4
                                onClicked: detailsModal.toggleFavoriteRequested(String(detailsModal.itemData.id || ""))
                            }
                        }

                        // Button 5: Pin to Dock
                        Rectangle {
                            readonly property bool foc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 5
                            width: Math.round(44 * detailsModal.uiScale)
                            height: width
                            radius: Math.round(12 * detailsModal.uiScale)
                            color: detailsModal.isPinned
                                   ? Theme.withAlpha(Theme.accent, foc ? 0.30 : 0.18)
                                   : (foc ? Theme.withAlpha(Theme.accent, 0.18) : Theme.glass)
                            border.width: foc ? 2 : 1
                            border.color: (foc || detailsModal.isPinned) ? Theme.accent : Theme.glassBorder

                            VectorIcon {
                                anchors.centerIn: parent
                                width: Math.round(19 * detailsModal.uiScale)
                                height: width
                                iconName: detailsModal.isPinned ? "pin_filled" : "pin"
                                color: detailsModal.isPinned ? Theme.accent : Theme.fg
                            }
                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onEntered: detailsModal.focusedBtn = 5
                                onClicked: detailsModal.togglePinRequested(String(detailsModal.itemData.id || ""))
                            }
                        }

                        // Button 6: Trash (Uninstall / Remove)
                        Rectangle {
                            readonly property bool foc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 6
                            width: Math.round(44 * detailsModal.uiScale)
                            height: width
                            radius: Math.round(12 * detailsModal.uiScale)
                            color: foc ? Qt.rgba(239/255, 68/255, 68/255, 0.28) : Qt.rgba(239/255, 68/255, 68/255, 0.08)
                            border.width: foc ? 2 : 1
                            border.color: foc ? "#f87171" : Qt.rgba(248/255, 113/255, 113/255, 0.42)

                            VectorIcon {
                                anchors.centerIn: parent
                                width: Math.round(19 * detailsModal.uiScale)
                                height: width
                                iconName: "trash"
                                color: foc ? "#fecaca" : "#fca5a5"
                            }
                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onEntered: detailsModal.focusedBtn = 6
                                onClicked: {
                                    detailsModal.confirmUninstallOpen = true
                                    detailsModal.focusedBtn = 0
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
