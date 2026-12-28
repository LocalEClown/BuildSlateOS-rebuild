import QtQuick
import tokens 1.0

// Exact 1:1 port of Web UI #splash (.s-bloom / .s-lines / .s-orbit + greeting + version badge + loading bar)
Item {
    id: splashRoot
    property bool active: true
    property bool libraryReady: false
    property string splashStyle: "bloom" // "bloom" | "lines" | "orbit" | "random"
    property string versionText: "0.9.17"
    property real uiScale: 1.0

    signal finished()
    signal soundRequested()

    property bool _minElapsed: false
    property bool _closing: false
    property string _resolvedStyle: {
        var s = String(splashStyle || "bloom").toLowerCase()
        if (s === "bloom" || s === "lines" || s === "orbit") return s
        var opts = ["bloom", "lines", "orbit"]
        return opts[Math.floor(Math.random() * opts.length)]
    }

    readonly property string greetingText: {
        var hr = new Date().getHours()
        if (hr < 5) return "LATE NIGHT SESSION"
        if (hr < 12) return "GOOD MORNING"
        if (hr < 17) return "WELCOME BACK"
        if (hr < 22) return "READY TO PLAY"
        return "GOOD EVENING"
    }

    function tryFinish() {
        if (_closing || !active) return
        if (_minElapsed && libraryReady) {
            beginFadeOut()
        }
    }

    function skipNow() {
        if (_closing || !active) return
        beginFadeOut()
    }

    function beginFadeOut() {
        if (_closing) return
        _closing = true
        fadeOutAnim.start()
    }

    onLibraryReadyChanged: tryFinish()

    anchors.fill: parent
    visible: active
    z: 200
    opacity: 1.0

    Component.onCompleted: {
        if (active) {
            soundRequested()
            minTimer.start()
            maxTimer.start()
            enterAnim.start()
        }
    }

    // Minimum visual duration so startup animation + jingle breathe naturally (1.9s)
    Timer {
        id: minTimer
        interval: 1850
        repeat: false
        onTriggered: {
            splashRoot._minElapsed = true
            splashRoot.tryFinish()
        }
    }

    // Safety cap (3.2s) so splash never hangs even if offline
    Timer {
        id: maxTimer
        interval: 3200
        repeat: false
        onTriggered: splashRoot.beginFadeOut()
    }

    NumberAnimation {
        id: fadeOutAnim
        target: splashRoot
        property: "opacity"
        to: 0.0
        duration: 520
        easing.type: Easing.OutCubic
        onFinished: {
            splashRoot.active = false
            splashRoot.finished()
        }
    }

    // #05060a deep cinema backdrop (matches styles.css #splash)
    Rectangle {
        anchors.fill: parent
        color: "#05060a"
    }

    // Ambient gradient wash
    Rectangle {
        anchors.fill: parent
        gradient: Gradient {
            GradientStop { position: 0.0; color: Theme.withAlpha(Theme.accent, 0.06) }
            GradientStop { position: 0.5; color: "transparent" }
            GradientStop { position: 1.0; color: Theme.withAlpha(Theme.accent2, 0.10) }
        }
    }

    // ---- Style 1: .s-bloom (expanding radial cyan-violet glow) ----
    Item {
        id: bloomLayer
        visible: splashRoot._resolvedStyle === "bloom"
        anchors.centerIn: parent
        width: Math.min(parent.width, parent.height) * 0.44
        height: width
        scale: 0.25
        opacity: 0.0

        Rectangle {
            anchors.fill: parent
            radius: width / 2
            color: Theme.withAlpha(Theme.accent, 0.16)
        }
        Rectangle {
            anchors.centerIn: parent
            width: parent.width * 0.72
            height: width
            radius: width / 2
            color: Theme.withAlpha(Theme.accent2, 0.20)
        }
        Rectangle {
            anchors.centerIn: parent
            width: parent.width * 0.44
            height: width
            radius: width / 2
            color: Theme.withAlpha(Theme.accent, 0.28)
        }
    }

    // ---- Style 2: .s-lines (sweeping horizontal light bars) ----
    Item {
        id: linesLayer
        visible: splashRoot._resolvedStyle === "lines"
        anchors.fill: parent

        Repeater {
            model: 6
            delegate: Rectangle {
                id: sweepBar
                required property int index
                y: parent.height * (index * 0.16 + 0.04)
                width: parent.width
                height: parent.height * 0.11
                x: -parent.width
                opacity: 0.0
                gradient: Gradient {
                    orientation: Gradient.Horizontal
                    GradientStop { position: 0.0; color: "transparent" }
                    GradientStop { position: 0.5; color: index % 2 === 0 ? Theme.withAlpha(Theme.accent, 0.34) : Theme.withAlpha(Theme.accent2, 0.30) }
                    GradientStop { position: 1.0; color: "transparent" }
                }

                SequentialAnimation {
                    running: splashRoot.active && splashRoot._resolvedStyle === "lines"
                    PauseAnimation { duration: sweepBar.index * 110 }
                    ParallelAnimation {
                        NumberAnimation { target: sweepBar; property: "x"; from: -splashRoot.width; to: splashRoot.width; duration: 1350; easing.type: Easing.InOutCubic }
                        SequentialAnimation {
                            NumberAnimation { target: sweepBar; property: "opacity"; to: 0.75; duration: 380; easing.type: Easing.OutQuad }
                            NumberAnimation { target: sweepBar; property: "opacity"; to: 0.0; duration: 920; easing.type: Easing.InQuad }
                        }
                    }
                }
            }
        }
    }

    // ---- Style 3: .s-orbit (expanding concentric accent rings) ----
    Item {
        id: orbitLayer
        visible: splashRoot._resolvedStyle === "orbit"
        anchors.fill: parent

        Repeater {
            model: [0.30, 0.48, 0.66]
            delegate: Rectangle {
                id: orbitRing
                required property real modelData
                required property int index
                anchors.centerIn: parent
                width: Math.min(splashRoot.width, splashRoot.height) * modelData
                height: width
                radius: width / 2
                color: "transparent"
                border.width: Math.max(2, Math.round(2 * splashRoot.uiScale))
                border.color: index % 2 === 0 ? Theme.accent : Theme.accent2
                scale: 0.12
                opacity: 0.0

                SequentialAnimation {
                    running: splashRoot.active && splashRoot._resolvedStyle === "orbit"
                    PauseAnimation { duration: orbitRing.index * 170 }
                    ParallelAnimation {
                        NumberAnimation { target: orbitRing; property: "scale"; from: 0.12; to: 1.08; duration: 1950; easing.type: Easing.OutCubic }
                        NumberAnimation { target: orbitRing; property: "rotation"; from: 0; to: 180; duration: 1950; easing.type: Easing.OutCubic }
                        SequentialAnimation {
                            NumberAnimation { target: orbitRing; property: "opacity"; to: 0.78; duration: 680; easing.type: Easing.OutQuad }
                            NumberAnimation { target: orbitRing; property: "opacity"; to: 0.0; duration: 1200; easing.type: Easing.InQuad }
                        }
                    }
                }
            }
        }
    }

    // Centerpiece: Real BuildSlateOS SVG mark + wide-tracked greeting + smooth loading bar
    Column {
        id: centerStack
        anchors.centerIn: parent
        spacing: Math.round(22 * splashRoot.uiScale)
        opacity: 0.0
        scale: 0.90

        // Glowing SVG Brand Mark (/native/ui/assets/icon.svg)
        Item {
            anchors.horizontalCenter: parent.horizontalCenter
            width: Math.round(96 * splashRoot.uiScale)
            height: width

            Rectangle {
                anchors.fill: parent
                anchors.margins: -Math.round(16 * splashRoot.uiScale)
                radius: width / 2
                color: Theme.withAlpha(Theme.accent, 0.18)
            }
            Rectangle {
                anchors.fill: parent
                anchors.margins: -Math.round(8 * splashRoot.uiScale)
                radius: Math.round(26 * splashRoot.uiScale)
                color: "transparent"
                border.width: 1
                border.color: Theme.withAlpha(Theme.accent, 0.45)
            }

            Image {
                anchors.fill: parent
                source: "../assets/icon.svg"
                fillMode: Image.PreserveAspectFit
                smooth: true
                mipmap: true
            }
        }

        // .splash-text (uppercase, wide letter-spacing, light/medium weight matching styles.css)
        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: splashRoot.greetingText
            color: "#ffffff"
            font.family: Theme.fontFamily
            font.pixelSize: Math.round(44 * splashRoot.uiScale)
            font.weight: Font.Light
            font.letterSpacing: Math.round(7 * splashRoot.uiScale)
        }

        // Subtle brand subtitle
        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: "BUILDSLATE OS"
            color: Theme.accent
            font.family: Theme.fontFamily
            font.pixelSize: Math.round(13 * splashRoot.uiScale)
            font.weight: Font.Bold
            font.letterSpacing: Math.round(4 * splashRoot.uiScale)
            opacity: 0.85
        }

        // Smooth animated loading track
        Rectangle {
            anchors.horizontalCenter: parent.horizontalCenter
            width: Math.round(220 * splashRoot.uiScale)
            height: Math.round(4 * splashRoot.uiScale)
            radius: height / 2
            color: Qt.rgba(1, 1, 1, 0.12)
            clip: true

            Rectangle {
                id: loadFill
                width: parent.width * (splashRoot.libraryReady ? 1.0 : 0.62)
                height: parent.height
                radius: height / 2
                gradient: Gradient {
                    orientation: Gradient.Horizontal
                    GradientStop { position: 0.0; color: Theme.accent }
                    GradientStop { position: 1.0; color: Theme.accent2 }
                }
                Behavior on width { NumberAnimation { duration: 750; easing.type: Easing.OutCubic } }
            }
        }
    }

    // Bottom-right .splash-version-badge
    Text {
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        anchors.rightMargin: Math.round(28 * splashRoot.uiScale)
        anchors.bottomMargin: Math.round(22 * splashRoot.uiScale)
        text: "v" + splashRoot.versionText
        color: Qt.rgba(1, 1, 1, 0.45)
        font.family: Theme.fontFamily
        font.pixelSize: Math.round(13 * splashRoot.uiScale)
        font.weight: Font.DemiBold
    }

    ParallelAnimation {
        id: enterAnim
        NumberAnimation { target: centerStack; property: "opacity"; from: 0.0; to: 1.0; duration: 1100; easing.type: Easing.OutCubic }
        NumberAnimation { target: centerStack; property: "scale"; from: 0.90; to: 1.0; duration: 1300; easing.type: Easing.OutCubic }
        SequentialAnimation {
            ParallelAnimation {
                NumberAnimation { target: bloomLayer; property: "scale"; from: 0.22; to: 2.2; duration: 2100; easing.type: Easing.OutCubic }
                SequentialAnimation {
                    NumberAnimation { target: bloomLayer; property: "opacity"; from: 0.0; to: 0.92; duration: 950; easing.type: Easing.OutQuad }
                    NumberAnimation { target: bloomLayer; property: "opacity"; from: 0.92; to: 0.15; duration: 1150; easing.type: Easing.InQuad }
                }
            }
        }
    }

    MouseArea {
        anchors.fill: parent
        onClicked: splashRoot.skipNow()
    }
}
