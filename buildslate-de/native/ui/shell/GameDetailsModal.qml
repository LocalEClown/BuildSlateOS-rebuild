import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 visual & functional port of Web UI Game Details Modal (.gd-sheet + .gd-options, styles.css & gamedetails.js)
// Overview matches the user screenshot 1:1; Gear button opens the full 4-tab Game Options panel
// (Choose artwork, General, Music, Manage) and Trash opens inline Uninstall confirmation with Delete Saves toggle.
Item {
    id: detailsModal
    property bool open: false
    property var itemData: ({})
    property var extraInfo: ({})
    property var allTabs: []
    property bool musicEnabled: true
    property var sgdbSearchResults: []
    property var sgdbAssets: []
    property string sgdbStatus: ""
    property var themeCandidates: []
    property var protonTools: []
    property var protonAssigned: ({})
    property real uiScale: 1.0

    property bool optionsOpen: false
    property int optionsTab: 0 // 0=Choose artwork, 1=General, 2=Music, 3=Manage
    property bool sgdbBrowserOpen: false
    property bool confirmUninstallOpen: false
    property bool deleteSavesChecked: false
    property int focusedBtn: 0 // Overview: 0=Play, 1=Options, 2=Stop, 3=Music, 4=Favorite, 5=Pin, 6=Uninstall, 7=Close
                               // Confirm: 0=Cancel, 1=DeleteSavesToggle, 2=Uninstall

    // Editable options state synced when itemData changes or Options opens
    property string editTitle: ""
    property string editDescription: ""
    property string editType: "game"
    property string editInputBridge: "auto"
    property string sgdbQuery: ""
    property string selectedArtKind: "grid" // "grid" | "hero" | "logo"
    property int selectedSgdbGameId: 0
    property string themeQuery: ""
    property real editTrimSec: 0.0

    readonly property bool textInputFocused: sgdbInput.activeFocus || titleInput.activeFocus || descInput.activeFocus || themeInput.activeFocus

    signal closeRequested()
    signal playRequested(string itemId)
    signal refreshMetaRequested(string itemId)
    signal optionsOpenedRequested(string itemId)
    signal stopRunningRequested(string itemId, string title)
    signal toggleMusicRequested()
    signal toggleFavoriteRequested(string itemId)
    signal togglePinRequested(string itemId)
    signal uninstallRequested(string itemId, bool deleteSaves)
    signal saveMetaRequested(string itemId, string title, string description, string itemType, string inputBridge)
    signal toggleTabRequested(string itemId, string tabId)
    signal resetArtworkRequested(string itemId, string kind)
    signal refetchArtworkRequested(string itemId)
    signal searchSgdbRequested(string query)
    signal loadSgdbAssetsRequested(int gameId, string kind)
    signal applySgdbAssetRequested(string itemId, string kind, string url)
    signal searchThemeRequested(string itemId, string query)
    signal selectThemeRequested(string itemId, string url, string title, string source, string mode)
    signal setThemeTrimRequested(string itemId, real trimSec)
    signal setProtonRequested(string itemId, string tool, int appid)
    signal sfxMove()
    signal sfxConfirm()

    readonly property bool isRunning: Boolean(itemData.running)
    readonly property bool isFav: Boolean(itemData.favorite)
    readonly property bool isPinned: Boolean(itemData.pinned)
    readonly property bool isGameItem: String(itemData.type || "game").toLowerCase() !== "app"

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

    readonly property string categoryLabel: isGameItem ? "Game" : "App"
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

    readonly property string hltbMain: {
        var v = String((extraInfo && extraInfo.hltbMain) || itemData.hltbMain || "").trim()
        return v.length > 0 ? v : (isGameItem ? "N/A" : "")
    }
    readonly property string hltbExtra: {
        var v = String((extraInfo && extraInfo.hltbExtra) || itemData.hltbExtra || "").trim()
        return v.length > 0 ? v : (isGameItem ? "N/A" : "")
    }
    readonly property string hltbComp: {
        var v = String((extraInfo && extraInfo.hltbComp) || itemData.hltbComp || "").trim()
        return v.length > 0 ? v : (isGameItem ? "N/A" : "")
    }

    readonly property var assignableTabs: {
        var out = []
        var src = Array.isArray(allTabs) ? allTabs : []
        for (var i = 0; i < src.length; i++) {
            var t = src[i]
            if (!t) continue
            var tid = String(t.id || "").toLowerCase()
            if (tid === "recent" || tid === "all" || tid === "favorites") continue
            out.push({ id: tid, label: String(t.label || tid) })
        }
        return out
    }

    readonly property var assignedTabsList: {
        var raw = itemData && itemData.assignedTabs ? itemData.assignedTabs : []
        return Array.isArray(raw) ? raw : []
    }

    readonly property string currentProtonLayer: {
        var iid = String(itemData.id || "")
        if (protonAssigned && protonAssigned[iid]) return String(protonAssigned[iid])
        return "Auto (Default)"
    }

    function hasTabAssigned(tid) {
        var target = String(tid || "").toLowerCase()
        for (var i = 0; i < assignedTabsList.length; i++) {
            if (String(assignedTabsList[i]).toLowerCase() === target) return true
        }
        return false
    }

    function syncEditableFields() {
        editTitle = String(itemData.title || "")
        editDescription = String((extraInfo && extraInfo.description) || itemData.description || "")
        editType = String(itemData.type || "game").toLowerCase() === "app" ? "app" : "game"
        var ib = String(itemData.inputBridge || "auto").toLowerCase()
        editInputBridge = (ib === "hybrid" || ib === "keys" || ib === "off") ? ib : "auto"
        sgdbQuery = String(itemData.title || "")
        themeQuery = String(itemData.title || "")
        editTrimSec = Number(itemData.musicTrimStart || 0)
    }

    function openOptionsPanel() {
        if (optionsOpen) {
            clearTextFocus()
            optionsOpen = false
            focusedBtn = 1
            return
        }
        syncEditableFields()
        confirmUninstallOpen = false
        optionsOpen = true
        optionsTab = 0
        sgdbBrowserOpen = false
        optionsOpenedRequested(String(itemData.id || ""))
    }

    function clearTextFocus() {
        if (sgdbInput.activeFocus) sgdbInput.focus = false
        if (titleInput.activeFocus) titleInput.focus = false
        if (descInput.activeFocus) descInput.focus = false
        if (themeInput.activeFocus) themeInput.focus = false
    }

    function switchOptionsTab(delta) {
        if (!optionsOpen) return
        clearTextFocus()
        optionsTab = (optionsTab + delta + 4) % 4
        optFadeAnim.restart()
        sfxMove()
    }

    function moveFocus(delta) {
        if (confirmUninstallOpen) {
            focusedBtn = (focusedBtn + delta + 3) % 3
            sfxMove()
            return
        }
        if (optionsOpen) {
            switchOptionsTab(delta)
            return
        }
        focusedBtn = (focusedBtn + delta + 8) % 8
        sfxMove()
    }

    function handleBack() {
        if (textInputFocused) {
            clearTextFocus()
            return
        }
        if (confirmUninstallOpen) {
            confirmUninstallOpen = false
            focusedBtn = 6
            return
        }
        if (optionsOpen) {
            optionsOpen = false
            focusedBtn = 1
            return
        }
        closeRequested()
    }

    function triggerFocused() {
        var iid = String(itemData.id || "")
        if (confirmUninstallOpen) {
            if (focusedBtn === 1) {
                deleteSavesChecked = !deleteSavesChecked
                sfxMove()
            } else if (focusedBtn === 2) {
                confirmUninstallOpen = false
                optionsOpen = false
                sfxConfirm()
                uninstallRequested(iid, deleteSavesChecked)
            } else {
                confirmUninstallOpen = false
                focusedBtn = 6
            }
            return
        }
        if (optionsOpen) {
            if (optionsTab === 1) {
                sfxConfirm()
                saveMetaRequested(iid, editTitle, editDescription, editType, editInputBridge)
            } else if (optionsTab === 0 && sgdbQuery.trim().length > 0) {
                sfxConfirm()
                searchSgdbRequested(sgdbQuery.trim())
            } else if (optionsTab === 2 && themeQuery.trim().length > 0) {
                sfxConfirm()
                searchThemeRequested(iid, themeQuery.trim())
            }
            return
        }
        sfxConfirm()
        if (focusedBtn === 0) playRequested(iid)
        else if (focusedBtn === 1) openOptionsPanel()
        else if (focusedBtn === 2) {
            if (isRunning) stopRunningRequested(iid, String(itemData.title || ""))
        } else if (focusedBtn === 3) toggleMusicRequested()
        else if (focusedBtn === 4) toggleFavoriteRequested(iid)
        else if (focusedBtn === 5) togglePinRequested(iid)
        else if (focusedBtn === 6) {
            deleteSavesChecked = false
            confirmUninstallOpen = true
            focusedBtn = 0
        } else closeRequested()
    }

    onOpenChanged: {
        if (open) {
            optionsOpen = false
            optionsTab = 0
            sgdbBrowserOpen = false
            confirmUninstallOpen = false
            deleteSavesChecked = false
            focusedBtn = 0
            selectedSgdbGameId = 0
            selectedArtKind = "grid"
            syncEditableFields()
        } else {
            clearTextFocus()
        }
    }

    onItemDataChanged: {
        if (open && !textInputFocused) {
            syncEditableFields()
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

            Rectangle {
                anchors.fill: parent
                color: Theme.mixColor(detailsModal.itemData.color || "#3b1d36", sheet.color, 0.36, 1.0)
            }

            Image {
                id: heroArt
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.top: parent.top
                height: detailsModal.optionsOpen ? Math.round(210 * detailsModal.uiScale) : parent.height
                source: String(detailsModal.itemData.heroUrl || detailsModal.itemData.gridUrl || "")
                fillMode: Image.PreserveAspectCrop
                asynchronous: true
                smooth: true
                opacity: status === Image.Ready ? (detailsModal.optionsOpen ? 0.56 : 0.85) : 0.0
                Behavior on opacity { NumberAnimation { duration: 200 } }
                Behavior on height { NumberAnimation { duration: 220; easing.type: Easing.OutCubic } }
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
                    GradientStop { position: 0.0; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, detailsModal.optionsOpen ? 0.80 : 0.16) : Qt.rgba(10/255, 11/255, 20/255, detailsModal.optionsOpen ? 0.84 : 0.24) }
                    GradientStop { position: 0.52; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, detailsModal.optionsOpen ? 0.92 : 0.62) : Qt.rgba(14/255, 15/255, 25/255, detailsModal.optionsOpen ? 0.94 : 0.66) }
                    GradientStop { position: 0.82; color: Theme.isLight ? Theme.panelSolid : Qt.rgba(15/255, 16/255, 25/255, 0.96) }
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

        // ==================== UNIFIED SHEET LAYOUT (Banner + Action Strip + Optional Inline Options) ====================
        ColumnLayout {
            anchors.fill: parent
            anchors.leftMargin: Math.round(30 * detailsModal.uiScale)
            anchors.rightMargin: Math.round(30 * detailsModal.uiScale)
            anchors.topMargin: Math.round((detailsModal.optionsOpen ? 20 : 28) * detailsModal.uiScale)
            anchors.bottomMargin: Math.round((detailsModal.optionsOpen ? 18 : 26) * detailsModal.uiScale)
            spacing: Math.round((detailsModal.optionsOpen ? 12 : 18) * detailsModal.uiScale)

            // TOP BAR: Logo (Left) + Source Pill & Circular Close (Right) — ALWAYS VISIBLE
            RowLayout {
                Layout.fillWidth: true
                spacing: Math.round(16 * detailsModal.uiScale)

                Item {
                    Layout.fillWidth: true
                    Layout.preferredHeight: Math.round((detailsModal.optionsOpen ? 64 : 88) * detailsModal.uiScale)
                    Behavior on Layout.preferredHeight { NumberAnimation { duration: 190; easing.type: Easing.OutCubic } }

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

            // Flexible breathing room for hero artwork (overview mode only)
            Item {
                visible: !detailsModal.optionsOpen
                Layout.fillHeight: true
            }

            // MIDDLE METADATA: Cyan Genres/Players + Description + Release/Dev (overview mode only)
            ColumnLayout {
                visible: !detailsModal.optionsOpen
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

            // Inline Uninstall Confirmation Bar with "Also delete saves & Proton prefix data" toggle
            Rectangle {
                visible: detailsModal.confirmUninstallOpen
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(72 * detailsModal.uiScale)
                radius: Math.round(16 * detailsModal.uiScale)
                color: Qt.rgba(239/255, 68/255, 68/255, 0.16)
                border.width: 1
                border.color: Qt.rgba(248/255, 113/255, 113/255, 0.55)

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(18 * detailsModal.uiScale)
                    anchors.rightMargin: Math.round(18 * detailsModal.uiScale)
                    spacing: Math.round(12 * detailsModal.uiScale)

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(4 * detailsModal.uiScale)

                        Text {
                            Layout.fillWidth: true
                            text: "Remove or uninstall \"" + String(detailsModal.itemData.title || "") + "\"?"
                            color: "#fecaca"
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(14 * detailsModal.uiScale)
                            font.weight: Font.Bold
                            elide: Text.ElideRight
                        }

                        // Delete saves & Proton prefix checkbox toggle
                        Row {
                            spacing: Math.round(8 * detailsModal.uiScale)

                            Rectangle {
                                width: Math.round(18 * detailsModal.uiScale)
                                height: width
                                radius: Math.round(4 * detailsModal.uiScale)
                                color: detailsModal.deleteSavesChecked ? "#ef4444" : Qt.rgba(1, 1, 1, 0.08)
                                border.width: detailsModal.focusedBtn === 1 ? 2 : 1
                                border.color: detailsModal.focusedBtn === 1 ? Theme.accent : (detailsModal.deleteSavesChecked ? "#fca5a5" : Qt.rgba(1, 1, 1, 0.35))

                                Text {
                                    visible: detailsModal.deleteSavesChecked
                                    anchors.centerIn: parent
                                    text: "✓"
                                    color: "#ffffff"
                                    font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        detailsModal.deleteSavesChecked = !detailsModal.deleteSavesChecked
                                        detailsModal.sfxMove()
                                    }
                                }
                            }

                            Text {
                                anchors.verticalCenter: parent.verticalCenter
                                text: "Also delete saves & Proton prefix data"
                                color: detailsModal.deleteSavesChecked ? "#fecaca" : Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                font.weight: Font.Medium
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        detailsModal.deleteSavesChecked = !detailsModal.deleteSavesChecked
                                        detailsModal.sfxMove()
                                    }
                                }
                            }
                        }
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
                        border.width: detailsModal.focusedBtn === 2 ? 2 : 0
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
                                detailsModal.uninstallRequested(String(detailsModal.itemData.id || ""), detailsModal.deleteSavesChecked)
                            }
                        }
                    }
                }
            }

            // BOTTOM TRANSLUCENT ACTION BAR (.gd-bar) — ALWAYS VISIBLE (matches screenshot 1:1!)
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round((detailsModal.optionsOpen ? 102 : 118) * detailsModal.uiScale)
                radius: Math.round(18 * detailsModal.uiScale)
                color: Theme.isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.04) : Qt.rgba(14/255, 16/255, 26/255, 0.72)
                border.width: 1
                border.color: Theme.isLight ? Theme.glassBorder : Qt.rgba(1, 1, 1, 0.10)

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

                    // 3) Right 6 Square-Rounded Action Buttons (Gear=Options, Power, Speaker, Star, Pin, Trash)
                    Row {
                        spacing: Math.round(10 * detailsModal.uiScale)
                        Layout.alignment: Qt.AlignVCenter

                        // Button 1: Game Options (Gear) — highlighted violet with glow when optionsOpen!
                        Item {
                            readonly property bool foc: !detailsModal.confirmUninstallOpen && detailsModal.focusedBtn === 1
                            readonly property bool activeGear: detailsModal.optionsOpen
                            width: Math.round(44 * detailsModal.uiScale)
                            height: width

                            Rectangle {
                                visible: parent.activeGear
                                anchors.fill: parent
                                anchors.margins: -Math.round(3 * detailsModal.uiScale)
                                radius: Math.round(15 * detailsModal.uiScale)
                                color: Theme.withAlpha(Theme.accent2, 0.30)
                            }

                            Rectangle {
                                anchors.fill: parent
                                radius: Math.round(12 * detailsModal.uiScale)
                                color: parent.activeGear
                                       ? Theme.accent2
                                       : (parent.foc ? Theme.accent : Theme.glass)
                                border.width: (parent.activeGear || parent.foc) ? 0 : 1
                                border.color: Theme.glassBorder

                                VectorIcon {
                                    anchors.centerIn: parent
                                    width: Math.round(19 * detailsModal.uiScale)
                                    height: width
                                    iconName: "gear"
                                    color: parent.parent.activeGear ? "#ffffff" : (parent.parent.foc ? Theme.accentText : Theme.fg)
                                    accentColor: parent.parent.activeGear ? "#ffffff" : (parent.parent.foc ? Theme.accentText : Theme.fg)
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    onEntered: detailsModal.focusedBtn = 1
                                    onClicked: {
                                        detailsModal.sfxConfirm()
                                        detailsModal.openOptionsPanel()
                                    }
                                }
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

                        // Button 3: Speaker / Theme Music Toggle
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
                                    detailsModal.deleteSavesChecked = false
                                    detailsModal.confirmUninstallOpen = true
                                    detailsModal.focusedBtn = 0
                                }
                            }
                        }
                    }
                }
            }
            // ==================== INLINE GAME OPTIONS PANEL (.gd-options) — 1:1 SCREENSHOT ====================
            Rectangle {
                id: optionsCard
                visible: detailsModal.optionsOpen
                Layout.fillWidth: true
                Layout.fillHeight: true
                radius: Math.round(18 * detailsModal.uiScale)
                color: Theme.isLight ? Qt.rgba(1, 1, 1, 0.88) : Qt.rgba(14/255, 16/255, 25/255, 0.88)
                border.width: 1
                border.color: Theme.isLight ? Theme.glassBorder : Qt.rgba(1, 1, 1, 0.11)
                clip: true
                opacity: detailsModal.optionsOpen ? 1.0 : 0.0
                Behavior on opacity { NumberAnimation { duration: 190; easing.type: Easing.OutCubic } }

                ColumnLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(18 * detailsModal.uiScale)
                    anchors.rightMargin: Math.round(18 * detailsModal.uiScale)
                    anchors.topMargin: Math.round(14 * detailsModal.uiScale)
                    anchors.bottomMargin: Math.round(12 * detailsModal.uiScale)
                    spacing: Math.round(12 * detailsModal.uiScale)

                    // Options Header: "GAME OPTIONS  <Title>" left + compact segmented pill tabs right
                    RowLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(12 * detailsModal.uiScale)

                        Row {
                            Layout.fillWidth: true
                            spacing: Math.round(10 * detailsModal.uiScale)

                            Text {
                                anchors.verticalCenter: parent.verticalCenter
                                text: "GAME OPTIONS"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.9
                            }
                            Text {
                                anchors.verticalCenter: parent.verticalCenter
                                text: String(detailsModal.itemData.title || "Item")
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(14.5 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                elide: Text.ElideRight
                            }
                        }

                        // Compact segmented pill bar matching screenshot 1:1
                        Rectangle {
                            Layout.preferredWidth: Math.round(segRow.implicitWidth + 8 * detailsModal.uiScale)
                            Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)
                            radius: height / 2
                            color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.55 : 0.035)
                            border.width: 1
                            border.color: Theme.glassBorder

                            Row {
                                id: segRow
                                anchors.centerIn: parent
                                spacing: Math.round(2 * detailsModal.uiScale)

                                Repeater {
                                    model: ["Choose artwork", "General", "Music", "Manage"]
                                    delegate: Item {
                                        required property string modelData
                                        required property int index
                                        readonly property bool activeTab: detailsModal.optionsTab === index
                                        width: Math.round(segLbl.implicitWidth + 24 * detailsModal.uiScale)
                                        height: Math.round(32 * detailsModal.uiScale)

                                        // Soft outer purple halo glow on active tab pill (exact screenshot match!)
                                        Rectangle {
                                            visible: activeTab
                                            anchors.fill: parent
                                            anchors.margins: -Math.round(3 * detailsModal.uiScale)
                                            radius: height / 2
                                            color: Theme.withAlpha(Theme.accent2, 0.28)
                                        }

                                        Rectangle {
                                            anchors.fill: parent
                                            radius: height / 2
                                            color: activeTab ? Theme.accent : (segMa.containsMouse ? Theme.glass : "transparent")
                                            border.width: activeTab ? 1 : 0
                                            border.color: Theme.mixColor(Theme.accent, Theme.accent2, 0.5, 1.0)
                                            gradient: activeTab ? optTabGrad : null

                                            Gradient {
                                                id: optTabGrad
                                                orientation: Gradient.Horizontal
                                                GradientStop { position: 0.0; color: "#8be7ff" }
                                                GradientStop { position: 0.55; color: "#98a9fc" }
                                                GradientStop { position: 1.0; color: Theme.accent2 }
                                            }

                                            Text {
                                                id: segLbl
                                                anchors.centerIn: parent
                                                text: modelData
                                                color: activeTab ? "#090c12" : (segMa.containsMouse ? Theme.fg : Theme.fg2)
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                                font.weight: activeTab ? Font.Bold : Font.DemiBold
                                            }

                                            MouseArea {
                                                id: segMa
                                                anchors.fill: parent
                                                hoverEnabled: true
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: {
                                                    detailsModal.clearTextFocus()
                                                    detailsModal.optionsTab = index
                                                    optFadeAnim.restart()
                                                    detailsModal.sfxMove()
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 1
                        color: Theme.glassBorder
                    }

                    // Scrollable Tab Content Area
                    Flickable {
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        contentWidth: width
                        contentHeight: optBody.implicitHeight + Math.round(10 * detailsModal.uiScale)
                        clip: true
                        boundsBehavior: Flickable.StopAtBounds

                        ColumnLayout {
                            id: optBody
                            width: parent.width
                            spacing: Math.round(12 * detailsModal.uiScale)
                            opacity: 1.0

                            NumberAnimation {
                                id: optFadeAnim
                                target: optBody
                                property: "opacity"
                                from: 0.38
                                to: 1.0
                                duration: 170
                                easing.type: Easing.OutCubic
                            }

                            // -------- OPTIONS TAB 0: CHOOSE ARTWORK (1:1 SCREENSHOT: 3 VERTICAL CARDS + FOOTER) --------
                            ColumnLayout {
                                visible: detailsModal.optionsTab === 0
                                Layout.fillWidth: true
                                spacing: Math.round(12 * detailsModal.uiScale)

                                // 3 Equal Side-by-Side Artwork Cards (Box art, Hero art, Game logo)
                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Math.round(12 * detailsModal.uiScale)

                                    Repeater {
                                        model: [
                                            { kind: "grid", label: "Box art", url: String(detailsModal.itemData.gridUrl || "") },
                                            { kind: "hero", label: "Hero art", url: String(detailsModal.itemData.heroUrl || "") },
                                            { kind: "logo", label: "Game logo", url: String(detailsModal.itemData.logoUrl || "") }
                                        ]
                                        delegate: Rectangle {
                                            required property var modelData
                                            readonly property bool selKind: detailsModal.selectedArtKind === modelData.kind
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: Math.round(218 * detailsModal.uiScale)
                                            radius: Math.round(14 * detailsModal.uiScale)
                                            color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.55 : 0.028)
                                            border.width: selKind && detailsModal.sgdbBrowserOpen ? 2 : 1
                                            border.color: selKind && detailsModal.sgdbBrowserOpen ? Theme.accent : (artCardMa.containsMouse ? Theme.withAlpha(Theme.accent2, 0.55) : Theme.glassBorder)

                                            ColumnLayout {
                                                anchors.fill: parent
                                                anchors.margins: Math.round(12 * detailsModal.uiScale)
                                                spacing: Math.round(10 * detailsModal.uiScale)

                                                // Top row: "Box art" left + "SteamGridDB" pill right
                                                RowLayout {
                                                    Layout.fillWidth: true
                                                    spacing: Math.round(8 * detailsModal.uiScale)

                                                    Text {
                                                        Layout.fillWidth: true
                                                        text: modelData.label
                                                        color: Theme.fg
                                                        font.family: Theme.fontFamily
                                                        font.pixelSize: Math.round(14 * detailsModal.uiScale)
                                                        font.weight: Font.Bold
                                                        elide: Text.ElideRight
                                                    }

                                                    Rectangle {
                                                        Layout.preferredWidth: Math.round(sgdbPillLbl.implicitWidth + 22 * detailsModal.uiScale)
                                                        Layout.preferredHeight: Math.round(30 * detailsModal.uiScale)
                                                        radius: Math.round(8 * detailsModal.uiScale)
                                                        color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.72 : 0.06)
                                                        border.width: 1
                                                        border.color: selKind && detailsModal.sgdbBrowserOpen ? Theme.accent : Theme.glassBorder

                                                        Text {
                                                            id: sgdbPillLbl
                                                            anchors.centerIn: parent
                                                            text: "SteamGridDB"
                                                            color: Theme.fg
                                                            font.family: Theme.fontFamily
                                                            font.pixelSize: Math.round(11.5 * detailsModal.uiScale)
                                                            font.weight: Font.DemiBold
                                                        }

                                                        MouseArea {
                                                            anchors.fill: parent
                                                            cursorShape: Qt.PointingHandCursor
                                                            onClicked: {
                                                                detailsModal.selectedArtKind = modelData.kind
                                                                detailsModal.sgdbBrowserOpen = true
                                                                if (detailsModal.selectedSgdbGameId > 0) {
                                                                    detailsModal.loadSgdbAssetsRequested(detailsModal.selectedSgdbGameId, modelData.kind)
                                                                }
                                                            }
                                                        }
                                                    }
                                                }

                                                // Wide bordered thumbnail preview (matches screenshot 1:1!)
                                                Rectangle {
                                                    Layout.fillWidth: true
                                                    Layout.fillHeight: true
                                                    radius: Math.round(10 * detailsModal.uiScale)
                                                    color: Qt.rgba(0, 0, 0, 0.36)
                                                    border.width: 1
                                                    border.color: Qt.rgba(1, 1, 1, 0.09)
                                                    clip: true

                                                    Image {
                                                        anchors.fill: parent
                                                        anchors.margins: modelData.kind === "logo" ? Math.round(12 * detailsModal.uiScale) : 0
                                                        source: modelData.url
                                                        fillMode: modelData.kind === "logo" ? Image.PreserveAspectFit : Image.PreserveAspectCrop
                                                        asynchronous: true
                                                        smooth: true
                                                    }
                                                    Text {
                                                        visible: !modelData.url
                                                        anchors.centerIn: parent
                                                        text: "No artwork"
                                                        color: Theme.fg2
                                                        font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                                    }
                                                }
                                            }

                                            MouseArea {
                                                id: artCardMa
                                                anchors.fill: parent
                                                z: -1
                                                hoverEnabled: true
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: {
                                                    detailsModal.selectedArtKind = modelData.kind
                                                    if (detailsModal.selectedSgdbGameId > 0) {
                                                        detailsModal.loadSgdbAssetsRequested(detailsModal.selectedSgdbGameId, modelData.kind)
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }

                                // Footer Actions Row matching screenshot 1:1:
                                // Left: "Browse SteamGridDB" (cyan->violet glow) + "Create Custom Art"
                                // Right: "Re-fetch artwork" + "Reset changes"
                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Math.round(10 * detailsModal.uiScale)

                                    Item {
                                        Layout.preferredWidth: Math.round(168 * detailsModal.uiScale)
                                        Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)

                                        Rectangle {
                                            anchors.fill: parent
                                            anchors.margins: -Math.round(3 * detailsModal.uiScale)
                                            radius: Math.round(13 * detailsModal.uiScale)
                                            color: Theme.withAlpha(Theme.accent2, 0.28)
                                        }

                                        Rectangle {
                                            anchors.fill: parent
                                            radius: Math.round(10 * detailsModal.uiScale)
                                            gradient: Gradient {
                                                orientation: Gradient.Horizontal
                                                GradientStop { position: 0.0; color: "#8be7ff" }
                                                GradientStop { position: 0.52; color: "#98a9fc" }
                                                GradientStop { position: 1.0; color: Theme.accent2 }
                                            }
                                            Text {
                                                anchors.centerIn: parent
                                                text: detailsModal.sgdbBrowserOpen ? "Hide SteamGridDB" : "Browse SteamGridDB"
                                                color: "#090c12"
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: {
                                                    detailsModal.sgdbBrowserOpen = !detailsModal.sgdbBrowserOpen
                                                    detailsModal.sfxConfirm()
                                                    if (detailsModal.sgdbBrowserOpen && detailsModal.sgdbQuery.trim().length > 0 && (!detailsModal.sgdbSearchResults || detailsModal.sgdbSearchResults.length === 0)) {
                                                        detailsModal.searchSgdbRequested(detailsModal.sgdbQuery.trim())
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    Rectangle {
                                        Layout.preferredWidth: Math.round(146 * detailsModal.uiScale)
                                        Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)
                                        radius: Math.round(10 * detailsModal.uiScale)
                                        color: Theme.glass
                                        border.width: 1
                                        border.color: Theme.glassBorder
                                        Text {
                                            anchors.centerIn: parent
                                            text: "Create Custom Art"
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: {
                                                detailsModal.sgdbBrowserOpen = true
                                                detailsModal.sfxMove()
                                            }
                                        }
                                    }

                                    Item { Layout.fillWidth: true }

                                    Rectangle {
                                        Layout.preferredWidth: Math.round(142 * detailsModal.uiScale)
                                        Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)
                                        radius: Math.round(10 * detailsModal.uiScale)
                                        color: Theme.glass
                                        border.width: 1
                                        border.color: Theme.glassBorder
                                        Text {
                                            anchors.centerIn: parent
                                            text: "Re-fetch artwork"
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: detailsModal.refetchArtworkRequested(String(detailsModal.itemData.id || ""))
                                        }
                                    }

                                    Rectangle {
                                        Layout.preferredWidth: Math.round(126 * detailsModal.uiScale)
                                        Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)
                                        radius: Math.round(10 * detailsModal.uiScale)
                                        color: Theme.glass
                                        border.width: 1
                                        border.color: Theme.glassBorder
                                        Text {
                                            anchors.centerIn: parent
                                            text: "Reset changes"
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: detailsModal.resetArtworkRequested(String(detailsModal.itemData.id || ""), detailsModal.selectedArtKind)
                                        }
                                    }
                                }

                                // Expandable Inline SteamGridDB Search & Asset Picker
                                ColumnLayout {
                                    visible: detailsModal.sgdbBrowserOpen || (detailsModal.sgdbSearchResults && detailsModal.sgdbSearchResults.length > 0) || (detailsModal.sgdbAssets && detailsModal.sgdbAssets.length > 0)
                                    Layout.fillWidth: true
                                    spacing: Math.round(10 * detailsModal.uiScale)

                                    RowLayout {
                                        Layout.fillWidth: true
                                        spacing: Math.round(10 * detailsModal.uiScale)

                                        Rectangle {
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: Math.round(40 * detailsModal.uiScale)
                                            radius: Math.round(10 * detailsModal.uiScale)
                                            color: Qt.rgba(0, 0, 0, 0.30)
                                            border.width: sgdbInput.activeFocus ? 2 : 1
                                            border.color: sgdbInput.activeFocus ? Theme.accent : Theme.glassBorder

                                            TextInput {
                                                id: sgdbInput
                                                anchors.fill: parent
                                                anchors.leftMargin: Math.round(12 * detailsModal.uiScale)
                                                anchors.rightMargin: Math.round(12 * detailsModal.uiScale)
                                                verticalAlignment: TextInput.AlignVCenter
                                                text: detailsModal.sgdbQuery
                                                onTextEdited: detailsModal.sgdbQuery = text
                                                color: Theme.fg
                                                selectionColor: Theme.accent
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                                clip: true
                                                onAccepted: {
                                                    if (text.trim().length > 0) detailsModal.searchSgdbRequested(text.trim())
                                                }
                                            }
                                        }

                                        Rectangle {
                                            Layout.preferredWidth: Math.round(156 * detailsModal.uiScale)
                                            Layout.preferredHeight: Math.round(40 * detailsModal.uiScale)
                                            radius: Math.round(10 * detailsModal.uiScale)
                                            gradient: Gradient {
                                                orientation: Gradient.Horizontal
                                                GradientStop { position: 0.0; color: "#8be7ff" }
                                                GradientStop { position: 1.0; color: Theme.accent2 }
                                            }
                                            Text {
                                                anchors.centerIn: parent
                                                text: "Search SteamGridDB"
                                                color: "#090c12"
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: {
                                                    detailsModal.clearTextFocus()
                                                    if (detailsModal.sgdbQuery.trim().length > 0) {
                                                        detailsModal.searchSgdbRequested(detailsModal.sgdbQuery.trim())
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    Text {
                                        visible: detailsModal.sgdbStatus.length > 0
                                        Layout.fillWidth: true
                                        text: detailsModal.sgdbStatus
                                        color: Theme.accent
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                        wrapMode: Text.WordWrap
                                    }

                                    Flow {
                                        visible: detailsModal.sgdbSearchResults && detailsModal.sgdbSearchResults.length > 0
                                        Layout.fillWidth: true
                                        spacing: Math.round(8 * detailsModal.uiScale)

                                        Repeater {
                                            model: detailsModal.sgdbSearchResults
                                            delegate: Rectangle {
                                                required property var modelData
                                                readonly property bool isPicked: Number(modelData.id || 0) === detailsModal.selectedSgdbGameId
                                                width: Math.round(sgdbGameLbl.implicitWidth + 24 * detailsModal.uiScale)
                                                height: Math.round(30 * detailsModal.uiScale)
                                                radius: Math.round(9 * detailsModal.uiScale)
                                                color: isPicked ? Theme.withAlpha(Theme.accent, 0.25) : Theme.glass
                                                border.width: 1
                                                border.color: isPicked ? Theme.accent : Theme.glassBorder

                                                Text {
                                                    id: sgdbGameLbl
                                                    anchors.centerIn: parent
                                                    text: String(modelData.name || "Game")
                                                    color: isPicked ? Theme.accent : Theme.fg
                                                    font.family: Theme.fontFamily
                                                    font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                                    font.weight: Font.DemiBold
                                                }
                                                MouseArea {
                                                    anchors.fill: parent
                                                    cursorShape: Qt.PointingHandCursor
                                                    onClicked: {
                                                        detailsModal.selectedSgdbGameId = Number(modelData.id || 0)
                                                        detailsModal.loadSgdbAssetsRequested(detailsModal.selectedSgdbGameId, detailsModal.selectedArtKind)
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    GridLayout {
                                        visible: detailsModal.sgdbAssets && detailsModal.sgdbAssets.length > 0
                                        Layout.fillWidth: true
                                        columns: detailsModal.selectedArtKind === "grid" ? 6 : 3
                                        columnSpacing: Math.round(10 * detailsModal.uiScale)
                                        rowSpacing: Math.round(10 * detailsModal.uiScale)

                                        Repeater {
                                            model: detailsModal.sgdbAssets
                                            delegate: Rectangle {
                                                required property var modelData
                                                Layout.fillWidth: true
                                                Layout.preferredHeight: Math.round((detailsModal.selectedArtKind === "grid" ? 148 : 98) * detailsModal.uiScale)
                                                radius: Math.round(10 * detailsModal.uiScale)
                                                color: Qt.rgba(0, 0, 0, 0.38)
                                                border.width: artMa.containsMouse ? 2 : 1
                                                border.color: artMa.containsMouse ? Theme.accent : Theme.glassBorder
                                                clip: true

                                                Image {
                                                    anchors.fill: parent
                                                    source: String(modelData.thumb || modelData.url || "")
                                                    fillMode: detailsModal.selectedArtKind === "logo" ? Image.PreserveAspectFit : Image.PreserveAspectCrop
                                                    asynchronous: true
                                                    smooth: true
                                                }

                                                MouseArea {
                                                    id: artMa
                                                    anchors.fill: parent
                                                    hoverEnabled: true
                                                    cursorShape: Qt.PointingHandCursor
                                                    onClicked: {
                                                        detailsModal.sfxConfirm()
                                                        detailsModal.applySgdbAssetRequested(
                                                            String(detailsModal.itemData.id || ""),
                                                            detailsModal.selectedArtKind,
                                                            String(modelData.url || modelData.thumb || "")
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                    // -------- OPTIONS TAB 1: GENERAL --------
                    ColumnLayout {
                        visible: detailsModal.optionsTab === 1
                        Layout.fillWidth: true
                        spacing: Math.round(14 * detailsModal.uiScale)

                        // Title + Description Inputs
                        GridLayout {
                            Layout.fillWidth: true
                            columns: 2
                            columnSpacing: Math.round(14 * detailsModal.uiScale)
                            rowSpacing: Math.round(10 * detailsModal.uiScale)

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: Math.round(5 * detailsModal.uiScale)
                                Text {
                                    text: "DISPLAY TITLE"
                                    color: Theme.fg2
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(11 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                    font.letterSpacing: 0.9
                                }
                                Rectangle {
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                    radius: Math.round(10 * detailsModal.uiScale)
                                    color: Qt.rgba(0, 0, 0, 0.28)
                                    border.width: titleInput.activeFocus ? 2 : 1
                                    border.color: titleInput.activeFocus ? Theme.accent : Theme.glassBorder
                                    TextInput {
                                        id: titleInput
                                        anchors.fill: parent
                                        anchors.leftMargin: Math.round(12 * detailsModal.uiScale)
                                        anchors.rightMargin: Math.round(12 * detailsModal.uiScale)
                                        verticalAlignment: TextInput.AlignVCenter
                                        text: detailsModal.editTitle
                                        onTextEdited: detailsModal.editTitle = text
                                        color: Theme.fg
                                        selectionColor: Theme.accent
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13.5 * detailsModal.uiScale)
                                        clip: true
                                    }
                                }
                            }

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: Math.round(5 * detailsModal.uiScale)
                                Text {
                                    text: "CATEGORY"
                                    color: Theme.fg2
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(11 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                    font.letterSpacing: 0.9
                                }
                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Math.round(8 * detailsModal.uiScale)
                                    Repeater {
                                        model: [{ id: "game", label: "Game" }, { id: "app", label: "App" }]
                                        delegate: Rectangle {
                                            required property var modelData
                                            readonly property bool isSel: detailsModal.editType === modelData.id
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                            radius: Math.round(10 * detailsModal.uiScale)
                                            color: isSel ? Theme.withAlpha(Theme.accent, 0.24) : Theme.glass
                                            border.width: isSel ? 2 : 1
                                            border.color: isSel ? Theme.accent : Theme.glassBorder
                                            Text {
                                                anchors.centerIn: parent
                                                text: modelData.label
                                                color: isSel ? Theme.accent : Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: detailsModal.editType = modelData.id
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(5 * detailsModal.uiScale)
                            Text {
                                text: "DESCRIPTION"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.9
                            }
                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(44 * detailsModal.uiScale)
                                radius: Math.round(10 * detailsModal.uiScale)
                                color: Qt.rgba(0, 0, 0, 0.28)
                                border.width: descInput.activeFocus ? 2 : 1
                                border.color: descInput.activeFocus ? Theme.accent : Theme.glassBorder
                                TextInput {
                                    id: descInput
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(12 * detailsModal.uiScale)
                                    anchors.rightMargin: Math.round(12 * detailsModal.uiScale)
                                    verticalAlignment: TextInput.AlignVCenter
                                    text: detailsModal.editDescription
                                    onTextEdited: detailsModal.editDescription = text
                                    color: Theme.fg
                                    selectionColor: Theme.accent
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                    clip: true
                                }
                            }
                        }

                        // Per-App Controller Input Bridge
                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(6 * detailsModal.uiScale)
                            Text {
                                text: "PER-APP CONTROLLER INPUT BRIDGE"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.9
                            }
                            RowLayout {
                                Layout.fillWidth: true
                                spacing: Math.round(8 * detailsModal.uiScale)
                                Repeater {
                                    model: [
                                        { id: "auto", label: "Auto" },
                                        { id: "hybrid", label: "Keys + Cursor" },
                                        { id: "keys", label: "Keys Only" },
                                        { id: "off", label: "Off (Native Pad)" }
                                    ]
                                    delegate: Rectangle {
                                        required property var modelData
                                        readonly property bool isSel: detailsModal.editInputBridge === modelData.id
                                        Layout.fillWidth: true
                                        Layout.preferredHeight: Math.round(38 * detailsModal.uiScale)
                                        radius: Math.round(10 * detailsModal.uiScale)
                                        color: isSel ? Theme.withAlpha(Theme.accent, 0.24) : Theme.glass
                                        border.width: isSel ? 2 : 1
                                        border.color: isSel ? Theme.accent : Theme.glassBorder
                                        Text {
                                            anchors.centerIn: parent
                                            text: modelData.label
                                            color: isSel ? Theme.accent : Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: detailsModal.editInputBridge = modelData.id
                                        }
                                    }
                                }
                            }
                        }

                        // Top Navigation Tab Assignment
                        ColumnLayout {
                            visible: detailsModal.assignableTabs.length > 0
                            Layout.fillWidth: true
                            spacing: Math.round(6 * detailsModal.uiScale)
                            Text {
                                text: "SHOW IN TOP NAVIGATION TABS"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.9
                            }
                            Flow {
                                Layout.fillWidth: true
                                spacing: Math.round(8 * detailsModal.uiScale)
                                Repeater {
                                    model: detailsModal.assignableTabs
                                    delegate: Rectangle {
                                        required property var modelData
                                        readonly property bool activeAssign: detailsModal.hasTabAssigned(modelData.id)
                                        width: Math.round(tabChipLbl.implicitWidth + 26 * detailsModal.uiScale)
                                        height: Math.round(34 * detailsModal.uiScale)
                                        radius: height / 2
                                        color: activeAssign ? Theme.withAlpha(Theme.accent, 0.24) : Theme.glass
                                        border.width: 1
                                        border.color: activeAssign ? Theme.accent : Theme.glassBorder
                                        Text {
                                            id: tabChipLbl
                                            anchors.centerIn: parent
                                            text: (activeAssign ? "✓ " : "+ ") + modelData.label
                                            color: activeAssign ? Theme.accent : Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: detailsModal.toggleTabRequested(String(detailsModal.itemData.id || ""), modelData.id)
                                        }
                                    }
                                }
                            }
                        }

                        // Save Button
                        RowLayout {
                            Layout.fillWidth: true
                            Item { Layout.fillWidth: true }
                            Rectangle {
                                Layout.preferredWidth: Math.round(170 * detailsModal.uiScale)
                                Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                radius: Math.round(11 * detailsModal.uiScale)
                                gradient: Gradient {
                                    orientation: Gradient.Horizontal
                                    GradientStop { position: 0.0; color: "#8be7ff" }
                                    GradientStop { position: 1.0; color: Theme.accent2 }
                                }
                                Text {
                                    anchors.centerIn: parent
                                    text: "Save Changes"
                                    color: "#090c12"
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(13.5 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        detailsModal.clearTextFocus()
                                        detailsModal.sfxConfirm()
                                        detailsModal.saveMetaRequested(
                                            String(detailsModal.itemData.id || ""),
                                            detailsModal.editTitle,
                                            detailsModal.editDescription,
                                            detailsModal.editType,
                                            detailsModal.editInputBridge
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // -------- OPTIONS TAB 2: MUSIC --------
                    ColumnLayout {
                        visible: detailsModal.optionsTab === 2
                        Layout.fillWidth: true
                        spacing: Math.round(14 * detailsModal.uiScale)

                        // Current Theme Summary + Global Toggle
                        Rectangle {
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(68 * detailsModal.uiScale)
                            radius: Math.round(14 * detailsModal.uiScale)
                            color: Theme.glass
                            border.width: 1
                            border.color: Theme.glassBorder

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: Math.round(16 * detailsModal.uiScale)
                                anchors.rightMargin: Math.round(16 * detailsModal.uiScale)
                                spacing: Math.round(12 * detailsModal.uiScale)

                                ColumnLayout {
                                    Layout.fillWidth: true
                                    spacing: 2
                                    Text {
                                        text: String(detailsModal.itemData.musicTitle || "Auto-matched Theme Track")
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(14 * detailsModal.uiScale)
                                        font.weight: Font.Bold
                                        elide: Text.ElideRight
                                    }
                                    Text {
                                        text: detailsModal.itemData.musicUrl
                                              ? ("Source: " + String(detailsModal.itemData.musicSource || "Custom"))
                                              : "Search below to pick a specific soundtrack theme for this item."
                                        color: Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                        elide: Text.ElideRight
                                    }
                                }

                                Rectangle {
                                    Layout.preferredWidth: Math.round(138 * detailsModal.uiScale)
                                    Layout.preferredHeight: Math.round(36 * detailsModal.uiScale)
                                    radius: Math.round(10 * detailsModal.uiScale)
                                    color: detailsModal.musicEnabled ? Qt.rgba(16/255, 185/255, 129/255, 0.24) : Qt.rgba(239/255, 68/255, 68/255, 0.24)
                                    border.width: 1
                                    border.color: detailsModal.musicEnabled ? "#34d399" : "#f87171"
                                    Text {
                                        anchors.centerIn: parent
                                        text: detailsModal.musicEnabled ? "Music: ON" : "Music: MUTED"
                                        color: detailsModal.musicEnabled ? "#34d399" : "#fca5a5"
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                        font.weight: Font.Bold
                                    }
                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: detailsModal.toggleMusicRequested()
                                    }
                                }
                            }
                        }

                        // Search Theme Music Row
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(10 * detailsModal.uiScale)

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                radius: Math.round(11 * detailsModal.uiScale)
                                color: Qt.rgba(0, 0, 0, 0.28)
                                border.width: themeInput.activeFocus ? 2 : 1
                                border.color: themeInput.activeFocus ? Theme.accent : Theme.glassBorder
                                TextInput {
                                    id: themeInput
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(12 * detailsModal.uiScale)
                                    anchors.rightMargin: Math.round(12 * detailsModal.uiScale)
                                    verticalAlignment: TextInput.AlignVCenter
                                    text: detailsModal.themeQuery
                                    onTextEdited: detailsModal.themeQuery = text
                                    color: Theme.fg
                                    selectionColor: Theme.accent
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(13.5 * detailsModal.uiScale)
                                    clip: true
                                    onAccepted: {
                                        if (text.trim().length > 0) detailsModal.searchThemeRequested(String(detailsModal.itemData.id || ""), text.trim())
                                    }
                                }
                            }

                            Rectangle {
                                Layout.preferredWidth: Math.round(138 * detailsModal.uiScale)
                                Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                radius: Math.round(11 * detailsModal.uiScale)
                                gradient: Gradient {
                                    orientation: Gradient.Horizontal
                                    GradientStop { position: 0.0; color: "#8be7ff" }
                                    GradientStop { position: 1.0; color: Theme.accent2 }
                                }
                                Text {
                                    anchors.centerIn: parent
                                    text: "Search Themes"
                                    color: "#090c12"
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        detailsModal.clearTextFocus()
                                        detailsModal.searchThemeRequested(String(detailsModal.itemData.id || ""), detailsModal.themeQuery.trim())
                                    }
                                }
                            }
                        }

                        // Trim Start Offset + Reset/Disable Actions
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(10 * detailsModal.uiScale)

                            Text {
                                text: "Intro Trim Start:"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                font.weight: Font.DemiBold
                            }

                            Rectangle {
                                Layout.preferredWidth: Math.round(38 * detailsModal.uiScale)
                                Layout.preferredHeight: Math.round(34 * detailsModal.uiScale)
                                radius: Math.round(8 * detailsModal.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text { anchors.centerIn: parent; text: "-1s"; color: Theme.fg; font.pixelSize: Math.round(12 * detailsModal.uiScale); font.weight: Font.Bold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: detailsModal.editTrimSec = Math.max(0, detailsModal.editTrimSec - 1) }
                            }
                            Text {
                                text: detailsModal.editTrimSec.toFixed(1) + "s"
                                color: Theme.accent
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13.5 * detailsModal.uiScale)
                                font.weight: Font.Bold
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.round(38 * detailsModal.uiScale)
                                Layout.preferredHeight: Math.round(34 * detailsModal.uiScale)
                                radius: Math.round(8 * detailsModal.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text { anchors.centerIn: parent; text: "+1s"; color: Theme.fg; font.pixelSize: Math.round(12 * detailsModal.uiScale); font.weight: Font.Bold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: detailsModal.editTrimSec = Math.min(180, detailsModal.editTrimSec + 1) }
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.round(98 * detailsModal.uiScale)
                                Layout.preferredHeight: Math.round(34 * detailsModal.uiScale)
                                radius: Math.round(8 * detailsModal.uiScale)
                                color: Theme.withAlpha(Theme.accent, 0.22)
                                border.width: 1
                                border.color: Theme.accent
                                Text { anchors.centerIn: parent; text: "Apply Trim"; color: Theme.accent; font.pixelSize: Math.round(12 * detailsModal.uiScale); font.weight: Font.Bold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: detailsModal.setThemeTrimRequested(String(detailsModal.itemData.id || ""), detailsModal.editTrimSec) }
                            }

                            Item { Layout.fillWidth: true }

                            Rectangle {
                                Layout.preferredWidth: Math.round(108 * detailsModal.uiScale)
                                Layout.preferredHeight: Math.round(34 * detailsModal.uiScale)
                                radius: Math.round(8 * detailsModal.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text { anchors.centerIn: parent; text: "Reset Auto"; color: Theme.fg; font.pixelSize: Math.round(12 * detailsModal.uiScale); font.weight: Font.DemiBold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: detailsModal.selectThemeRequested(String(detailsModal.itemData.id || ""), "", "", "", "auto") }
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.round(118 * detailsModal.uiScale)
                                Layout.preferredHeight: Math.round(34 * detailsModal.uiScale)
                                radius: Math.round(8 * detailsModal.uiScale)
                                color: Qt.rgba(239/255, 68/255, 68/255, 0.14)
                                border.width: 1
                                border.color: Qt.rgba(248/255, 113/255, 113/255, 0.45)
                                Text { anchors.centerIn: parent; text: "Disable Theme"; color: "#fca5a5"; font.pixelSize: Math.round(12 * detailsModal.uiScale); font.weight: Font.DemiBold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: detailsModal.selectThemeRequested(String(detailsModal.itemData.id || ""), "", "", "", "off") }
                            }
                        }

                        // Theme Search Candidates List
                        Repeater {
                            model: detailsModal.themeCandidates
                            delegate: Rectangle {
                                required property var modelData
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(46 * detailsModal.uiScale)
                                radius: Math.round(10 * detailsModal.uiScale)
                                color: candMa.containsMouse ? Theme.glassHover : Theme.glass
                                border.width: 1
                                border.color: candMa.containsMouse ? Theme.accent : Theme.glassBorder

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(14 * detailsModal.uiScale)
                                    anchors.rightMargin: Math.round(14 * detailsModal.uiScale)
                                    Text {
                                        Layout.fillWidth: true
                                        text: String(modelData.title || modelData.name || "Track")
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                        font.weight: Font.DemiBold
                                        elide: Text.ElideRight
                                    }
                                    Text {
                                        text: String(modelData.source || "Select")
                                        color: Theme.accent
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(11.5 * detailsModal.uiScale)
                                        font.weight: Font.Bold
                                    }
                                }
                                MouseArea {
                                    id: candMa
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        detailsModal.sfxConfirm()
                                        detailsModal.selectThemeRequested(
                                            String(detailsModal.itemData.id || ""),
                                            String(modelData.url || ""),
                                            String(modelData.title || modelData.name || ""),
                                            String(modelData.source || "custom"),
                                            "custom"
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // -------- OPTIONS TAB 3: MANAGE --------
                    ColumnLayout {
                        visible: detailsModal.optionsTab === 3
                        Layout.fillWidth: true
                        spacing: Math.round(14 * detailsModal.uiScale)

                        // Item Metadata Summary Card
                        Rectangle {
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(92 * detailsModal.uiScale)
                            radius: Math.round(14 * detailsModal.uiScale)
                            color: Theme.glass
                            border.width: 1
                            border.color: Theme.glassBorder

                            ColumnLayout {
                                anchors.fill: parent
                                anchors.margins: Math.round(14 * detailsModal.uiScale)
                                spacing: Math.round(4 * detailsModal.uiScale)
                                Text {
                                    text: "SOURCE: " + detailsModal.sourceLabel + "   ·   CATEGORY: " + detailsModal.categoryLabel + (Number(detailsModal.itemData.appid || 0) > 0 ? ("   ·   APPID: " + Number(detailsModal.itemData.appid)) : "")
                                    color: Theme.accent
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(11.5 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                }
                                Text {
                                    Layout.fillWidth: true
                                    text: String(detailsModal.itemData.execPath || detailsModal.itemData.id || "")
                                    color: Theme.fg2
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                    elide: Text.ElideMiddle
                                }
                                Text {
                                    text: "Compatibility Layer: " + detailsModal.currentProtonLayer
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(12.5 * detailsModal.uiScale)
                                    font.weight: Font.DemiBold
                                }
                            }
                        }

                        // Proton / Compatibility Layer Selector
                        ColumnLayout {
                            visible: detailsModal.protonTools && detailsModal.protonTools.length > 0
                            Layout.fillWidth: true
                            spacing: Math.round(8 * detailsModal.uiScale)

                            Text {
                                text: "PROTON / COMPATIBILITY LAYER"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * detailsModal.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 0.9
                            }

                            Flow {
                                Layout.fillWidth: true
                                spacing: Math.round(8 * detailsModal.uiScale)

                                Repeater {
                                    model: detailsModal.protonTools
                                    delegate: Rectangle {
                                        required property var modelData
                                        readonly property string tName: typeof modelData === "string" ? modelData : String(modelData.id || modelData.name || "")
                                        readonly property string tLabel: typeof modelData === "string" ? modelData : String(modelData.label || modelData.name || modelData.id || "")
                                        readonly property bool isCur: detailsModal.currentProtonLayer === tName || detailsModal.currentProtonLayer === tLabel
                                        width: Math.round(pLbl.implicitWidth + 24 * detailsModal.uiScale)
                                        height: Math.round(34 * detailsModal.uiScale)
                                        radius: Math.round(9 * detailsModal.uiScale)
                                        color: isCur ? Theme.withAlpha(Theme.accent, 0.24) : Theme.glass
                                        border.width: isCur ? 2 : 1
                                        border.color: isCur ? Theme.accent : Theme.glassBorder

                                        Text {
                                            id: pLbl
                                            anchors.centerIn: parent
                                            text: tLabel
                                            color: isCur ? Theme.accent : Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12 * detailsModal.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: {
                                                detailsModal.sfxConfirm()
                                                detailsModal.setProtonRequested(String(detailsModal.itemData.id || ""), tName, Number(detailsModal.itemData.appid || 0))
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Manage Action Buttons Row
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(10 * detailsModal.uiScale)

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                radius: Math.round(11 * detailsModal.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text {
                                    anchors.centerIn: parent
                                    text: detailsModal.isFav ? "Remove Favorite" : "Add to Favorites"
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                    font.weight: Font.DemiBold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: detailsModal.toggleFavoriteRequested(String(detailsModal.itemData.id || ""))
                                }
                            }

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                radius: Math.round(11 * detailsModal.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text {
                                    anchors.centerIn: parent
                                    text: detailsModal.isPinned ? "Unpin from Dock" : "Pin to Dock"
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                    font.weight: Font.DemiBold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: detailsModal.togglePinRequested(String(detailsModal.itemData.id || ""))
                                }
                            }

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                radius: Math.round(11 * detailsModal.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text {
                                    anchors.centerIn: parent
                                    text: "Refresh Metadata"
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                    font.weight: Font.DemiBold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: detailsModal.refreshMetaRequested(String(detailsModal.itemData.id || ""))
                                }
                            }

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(42 * detailsModal.uiScale)
                                radius: Math.round(11 * detailsModal.uiScale)
                                color: Qt.rgba(239/255, 68/255, 68/255, 0.22)
                                border.width: 1
                                border.color: "#f87171"
                                Text {
                                    anchors.centerIn: parent
                                    text: "Uninstall / Remove"
                                    color: "#fecaca"
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        detailsModal.optionsOpen = false
                                        detailsModal.deleteSavesChecked = false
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
        }
    }
}
