import QtQuick
import tokens 1.0

// Crisp vector icons drawn via QtQuick Canvas matching every Web UI SVG icon 1:1
// (TopBar, Dock, Game Details 6-icon strip, Guide Bar Quick Controls, Settings, Power Modal).
Canvas {
    id: icon
    property string name: "gear"
    property string iconName: name
    property color strokeColor: Theme.accent
    property color color: strokeColor
    property color accentColor: Theme.accent2
    property real lineWidth: 2.0

    implicitWidth: 24
    implicitHeight: 24
    onNameChanged: { iconName = name; requestPaint() }
    onIconNameChanged: requestPaint()
    onStrokeColorChanged: { color = strokeColor; requestPaint() }
    onColorChanged: requestPaint()
    onAccentColorChanged: requestPaint()
    onLineWidthChanged: requestPaint()
    onWidthChanged: requestPaint()
    onHeightChanged: requestPaint()

    onPaint: {
        var ctx = getContext("2d")
        ctx.reset()
        var w = width
        var h = height
        if (w <= 0 || h <= 0) return
        var s = Math.min(w, h) / 24.0
        ctx.save()
        ctx.translate((w - 24 * s) / 2, (h - 24 * s) / 2)
        ctx.scale(s, s)
        var glyph = String(iconName || name || "gear")
        var c1 = Qt.color(color).toString()
        var c2 = Qt.color(accentColor).toString()
        ctx.strokeStyle = c1
        ctx.fillStyle = c1
        ctx.lineWidth = lineWidth
        ctx.lineCap = "round"
        ctx.lineJoin = "round"

        if (glyph === "play") {
            ctx.beginPath()
            ctx.moveTo(7.5, 5.0)
            ctx.lineTo(19.0, 12.0)
            ctx.lineTo(7.5, 19.0)
            ctx.closePath()
            ctx.fill()
        } else if (glyph === "close" || glyph === "x") {
            ctx.beginPath()
            ctx.moveTo(6.5, 6.5)
            ctx.lineTo(17.5, 17.5)
            ctx.moveTo(17.5, 6.5)
            ctx.lineTo(6.5, 17.5)
            ctx.stroke()
        } else if (glyph === "chevron_right") {
            ctx.beginPath()
            ctx.moveTo(9.0, 6.0)
            ctx.lineTo(15.0, 12.0)
            ctx.lineTo(9.0, 18.0)
            ctx.stroke()
        } else if (glyph === "chevron_left") {
            ctx.beginPath()
            ctx.moveTo(15.0, 6.0)
            ctx.lineTo(9.0, 12.0)
            ctx.lineTo(15.0, 18.0)
            ctx.stroke()
        } else if (glyph === "star" || glyph === "star_filled") {
            ctx.beginPath()
            var pts = [
                [12, 2.5], [14.9, 8.4], [21.4, 9.35], [16.7, 13.9], [17.8, 20.4],
                [12, 17.3], [6.2, 20.4], [7.3, 13.9], [2.6, 9.35], [9.1, 8.4]
            ]
            ctx.moveTo(pts[0][0], pts[0][1])
            for (var si = 1; si < pts.length; si++) ctx.lineTo(pts[si][0], pts[si][1])
            ctx.closePath()
            if (glyph === "star_filled") ctx.fill()
            else ctx.stroke()
        } else if (glyph === "pin" || glyph === "pin_filled") {
            ctx.beginPath()
            ctx.moveTo(12, 17)
            ctx.lineTo(12, 22)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(8, 3.5)
            ctx.lineTo(16, 3.5)
            ctx.lineTo(15, 10.5)
            ctx.lineTo(18.5, 14.5)
            ctx.lineTo(18.5, 16.5)
            ctx.lineTo(5.5, 16.5)
            ctx.lineTo(5.5, 14.5)
            ctx.lineTo(9, 10.5)
            ctx.closePath()
            if (glyph === "pin_filled") ctx.fill()
            else ctx.stroke()
        } else if (glyph === "trash") {
            ctx.beginPath()
            ctx.moveTo(3.5, 6.0)
            ctx.lineTo(20.5, 6.0)
            ctx.moveTo(9.0, 6.0)
            ctx.lineTo(9.0, 3.8)
            ctx.lineTo(15.0, 3.8)
            ctx.lineTo(15.0, 6.0)
            ctx.moveTo(5.5, 6.0)
            ctx.lineTo(6.6, 19.6)
            ctx.lineTo(17.4, 19.6)
            ctx.lineTo(18.5, 6.0)
            ctx.moveTo(10.0, 10.2)
            ctx.lineTo(10.0, 16.2)
            ctx.moveTo(14.0, 10.2)
            ctx.lineTo(14.0, 16.2)
            ctx.stroke()
        } else if (glyph === "power") {
            ctx.beginPath()
            ctx.arc(12, 13, 7.2, -Math.PI * 0.25, Math.PI * 1.25, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(12, 3.8)
            ctx.lineTo(12, 11.2)
            ctx.stroke()
        } else if (glyph === "gear" || glyph === "settings") {
            var cx = 12, cy = 12
            ctx.strokeStyle = c1
            ctx.beginPath()
            for (var i = 0; i < 8; i++) {
                var a = (i * Math.PI) / 4
                ctx.moveTo(cx + Math.cos(a) * 6.8, cy + Math.sin(a) * 6.8)
                ctx.lineTo(cx + Math.cos(a) * 9.5, cy + Math.sin(a) * 9.5)
            }
            ctx.lineWidth = lineWidth + 0.8
            ctx.stroke()
            ctx.lineWidth = lineWidth
            ctx.beginPath()
            ctx.arc(cx, cy, 6.2, 0, Math.PI * 2)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.arc(cx, cy, 2.7, 0, Math.PI * 2)
            ctx.stroke()
        } else if (glyph === "gamepad" || glyph === "controller") {
            ctx.beginPath()
            ctx.roundedRect(2.8, 7.2, 18.4, 9.6, 4.8, 4.8)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(8.0, 10.2)
            ctx.lineTo(8.0, 13.8)
            ctx.moveTo(6.2, 12)
            ctx.lineTo(9.8, 12)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(15.2, 11.2, 1.0, 0, Math.PI * 2)
            ctx.arc(17.2, 12.9, 1.0, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "wifi") {
            ctx.beginPath()
            ctx.arc(12, 17.8, 10.2, -Math.PI * 0.78, -Math.PI * 0.22, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 17.8, 6.6, -Math.PI * 0.76, -Math.PI * 0.24, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 17.8, 3.2, -Math.PI * 0.74, -Math.PI * 0.26, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 18.2, 1.35, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "bluetooth") {
            ctx.beginPath()
            ctx.moveTo(7.4, 8.0)
            ctx.lineTo(16.6, 16.0)
            ctx.lineTo(12.0, 20.0)
            ctx.lineTo(12.0, 4.0)
            ctx.lineTo(16.6, 8.0)
            ctx.lineTo(7.4, 16.0)
            ctx.stroke()
        } else if (glyph === "volume" || glyph === "mute" || glyph === "volume_mute") {
            ctx.beginPath()
            ctx.moveTo(3.5, 9.2)
            ctx.lineTo(7.8, 9.2)
            ctx.lineTo(12.2, 5.6)
            ctx.lineTo(12.2, 18.4)
            ctx.lineTo(7.8, 14.8)
            ctx.lineTo(3.5, 14.8)
            ctx.closePath()
            ctx.stroke()
            if (glyph === "volume") {
                ctx.beginPath()
                ctx.arc(12.2, 12, 3.6, -Math.PI * 0.32, Math.PI * 0.32)
                ctx.stroke()
                ctx.beginPath()
                ctx.arc(12.2, 12, 6.6, -Math.PI * 0.35, Math.PI * 0.35)
                ctx.stroke()
            } else {
                ctx.beginPath()
                ctx.moveTo(15.8, 9.2)
                ctx.lineTo(20.4, 14.8)
                ctx.moveTo(20.4, 9.2)
                ctx.lineTo(15.8, 14.8)
                ctx.stroke()
            }
        } else if (glyph === "mic" || glyph === "mic_mute") {
            ctx.beginPath()
            ctx.roundedRect(9.0, 3.5, 6.0, 10.5, 3.0, 3.0)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 11.5, 6.2, 0.12 * Math.PI, 0.88 * Math.PI, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(12, 17.7)
            ctx.lineTo(12, 21.0)
            ctx.moveTo(8.5, 21.0)
            ctx.lineTo(15.5, 21.0)
            ctx.stroke()
            if (glyph === "mic_mute") {
                ctx.beginPath()
                ctx.moveTo(4.0, 4.0)
                ctx.lineTo(20.0, 20.0)
                ctx.stroke()
            }
        } else if (glyph === "night_light" || glyph === "moon") {
            ctx.beginPath()
            ctx.arc(12.5, 12.2, 7.6, 0.35 * Math.PI, 1.72 * Math.PI, false)
            ctx.quadraticCurveTo(11.5, 12.5, 16.0, 18.6)
            ctx.stroke()
        } else if (glyph === "stay_awake" || glyph === "eye") {
            ctx.beginPath()
            ctx.moveTo(2.8, 12.0)
            ctx.quadraticCurveTo(12.0, 4.5, 21.2, 12.0)
            ctx.quadraticCurveTo(12.0, 19.5, 2.8, 12.0)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12.0, 12.0, 2.9, 0, Math.PI * 2)
            ctx.stroke()
        } else if (glyph === "airplane") {
            ctx.beginPath()
            ctx.moveTo(12, 3.0)
            ctx.lineTo(14, 9.5)
            ctx.lineTo(20.5, 12.5)
            ctx.lineTo(20.5, 14.2)
            ctx.lineTo(14, 13.0)
            ctx.lineTo(13.6, 18.2)
            ctx.lineTo(16.4, 20.0)
            ctx.lineTo(16.4, 21.2)
            ctx.lineTo(12, 19.8)
            ctx.lineTo(7.6, 21.2)
            ctx.lineTo(7.6, 20.0)
            ctx.lineTo(10.4, 18.2)
            ctx.lineTo(10, 13.0)
            ctx.lineTo(3.5, 14.2)
            ctx.lineTo(3.5, 12.5)
            ctx.lineTo(10, 9.5)
            ctx.closePath()
            ctx.stroke()
        } else if (glyph === "dnd" || glyph === "bell") {
            ctx.beginPath()
            ctx.moveTo(6.2, 15.6)
            ctx.lineTo(6.2, 10.6)
            ctx.arc(12, 10.6, 5.8, Math.PI, 0, false)
            ctx.lineTo(17.8, 15.6)
            ctx.lineTo(19.6, 17.6)
            ctx.lineTo(4.4, 17.6)
            ctx.closePath()
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 19.2, 1.6, 0, Math.PI)
            ctx.stroke()
            if (glyph === "dnd") {
                ctx.beginPath()
                ctx.moveTo(4.0, 4.0)
                ctx.lineTo(20.0, 20.0)
                ctx.stroke()
            }
        } else if (glyph === "brightness_up" || glyph === "brightness_down") {
            var rad = glyph === "brightness_up" ? 4.2 : 3.4
            ctx.beginPath()
            ctx.arc(12, 12, rad, 0, Math.PI * 2)
            ctx.stroke()
            var rays = glyph === "brightness_up" ? 8 : 6
            for (var bi = 0; bi < rays; bi++) {
                var ba = (bi * Math.PI * 2) / rays
                ctx.beginPath()
                ctx.moveTo(12 + Math.cos(ba) * (rad + 2.4), 12 + Math.sin(ba) * (rad + 2.4))
                ctx.lineTo(12 + Math.cos(ba) * (rad + (glyph === "brightness_up" ? 4.8 : 3.8)), 12 + Math.sin(ba) * (rad + (glyph === "brightness_up" ? 4.8 : 3.8)))
                ctx.stroke()
            }
        } else if (glyph === "music") {
            ctx.beginPath()
            ctx.moveTo(9.5, 17.2)
            ctx.lineTo(9.5, 6.2)
            ctx.lineTo(19.0, 4.2)
            ctx.lineTo(19.0, 15.2)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(7.2, 17.6, 2.6, 0, Math.PI * 2)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(16.7, 15.6, 2.6, 0, Math.PI * 2)
            ctx.stroke()
        } else if (glyph === "terminal") {
            ctx.beginPath()
            ctx.roundedRect(3.2, 4.8, 17.6, 14.4, 2.8, 2.8)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(7.2, 9.2)
            ctx.lineTo(10.4, 12.0)
            ctx.lineTo(7.2, 14.8)
            ctx.moveTo(12.2, 14.8)
            ctx.lineTo(16.6, 14.8)
            ctx.stroke()
        } else if (glyph === "folder") {
            ctx.beginPath()
            ctx.moveTo(3.5, 6.5)
            ctx.lineTo(9.5, 6.5)
            ctx.lineTo(11.5, 8.8)
            ctx.lineTo(20.5, 8.8)
            ctx.lineTo(20.5, 18.5)
            ctx.lineTo(3.5, 18.5)
            ctx.closePath()
            ctx.stroke()
        } else if (glyph === "mouse") {
            ctx.beginPath()
            ctx.roundedRect(6.5, 3.2, 11.0, 17.6, 5.5, 5.5)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(12.0, 6.5)
            ctx.lineTo(12.0, 10.5)
            ctx.stroke()
        } else if (glyph === "hud" || glyph === "sysmon") {
            ctx.beginPath()
            ctx.roundedRect(3.2, 5.2, 17.6, 13.6, 2.8, 2.8)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(6.2, 14.8)
            ctx.lineTo(9.4, 10.6)
            ctx.lineTo(12.6, 13.0)
            ctx.lineTo(17.4, 8.4)
            ctx.stroke()
        } else if (glyph === "theme") {
            ctx.beginPath()
            ctx.arc(12, 12, 7.6, 0, Math.PI * 2)
            ctx.stroke()
            ctx.fillStyle = c2
            ctx.beginPath()
            ctx.arc(12, 12, 7.6, -Math.PI * 0.5, Math.PI * 0.5, false)
            ctx.closePath()
            ctx.fill()
        } else if (glyph === "apps" || glyph === "addApp" || glyph === "add_app" || glyph === "guide") {
            ctx.strokeStyle = c1
            ctx.beginPath()
            ctx.roundedRect(3.8, 3.8, 6.8, 6.8, 2.0, 2.0)
            ctx.roundedRect(13.4, 3.8, 6.8, 6.8, 2.0, 2.0)
            ctx.roundedRect(3.8, 13.4, 6.8, 6.8, 2.0, 2.0)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(16.8, 13.6)
            ctx.lineTo(16.8, 20.0)
            ctx.moveTo(13.6, 16.8)
            ctx.lineTo(20.0, 16.8)
            ctx.stroke()
        } else if (glyph === "steam") {
            ctx.fillStyle = c1
            ctx.beginPath()
            ctx.arc(12, 12, 9.5, 0, Math.PI * 2)
            ctx.fill()
            ctx.strokeStyle = "#182442"
            ctx.fillStyle = "#182442"
            ctx.lineWidth = 2.0
            ctx.beginPath()
            ctx.arc(15.4, 9.4, 3.1, 0, Math.PI * 2)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(15.4, 9.4, 1.3, 0, Math.PI * 2)
            ctx.fill()
            ctx.beginPath()
            ctx.arc(9.8, 15.8, 2.5, 0, Math.PI * 2)
            ctx.stroke()
            ctx.lineWidth = 2.6
            ctx.beginPath()
            ctx.moveTo(2.8, 13.2)
            ctx.lineTo(8.0, 15.2)
            ctx.stroke()
            ctx.lineWidth = 2.1
            ctx.beginPath()
            ctx.moveTo(11.6, 14.3)
            ctx.lineTo(13.6, 11.4)
            ctx.stroke()
        } else if (glyph === "gog") {
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillStyle = c1
            ctx.font = "bold 9px sans-serif"
            ctx.fillText("gog", 12, 8.8)
            ctx.fillStyle = c2
            ctx.font = "bold 7px sans-serif"
            ctx.fillText("com", 12, 16.2)
        } else if (glyph === "luna") {
            var grad = ctx.createLinearGradient(5, 4, 19, 19)
            grad.addColorStop(0.0, c1)
            grad.addColorStop(1.0, c2)
            ctx.strokeStyle = grad
            ctx.fillStyle = grad
            ctx.lineWidth = 2.4
            ctx.beginPath()
            ctx.moveTo(12, 5.4)
            ctx.lineTo(18.2, 16.8)
            ctx.lineTo(5.8, 16.8)
            ctx.closePath()
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 5.4, 2.2, 0, Math.PI * 2)
            ctx.arc(18.2, 16.8, 2.2, 0, Math.PI * 2)
            ctx.arc(5.8, 16.8, 2.2, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "steamlink") {
            ctx.fillStyle = c1
            ctx.beginPath()
            ctx.roundedRect(3.2, 7.2, 17.6, 9.8, 4.9, 4.9)
            ctx.fill()
            ctx.strokeStyle = "#182442"
            ctx.fillStyle = "#182442"
            ctx.lineWidth = 1.9
            ctx.beginPath()
            ctx.moveTo(8.2, 10.1)
            ctx.lineTo(8.2, 14.1)
            ctx.moveTo(6.2, 12.1)
            ctx.lineTo(10.2, 12.1)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(15.2, 11.1, 1.15, 0, Math.PI * 2)
            ctx.arc(17.4, 13.0, 1.15, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "epic") {
            ctx.strokeStyle = c1
            ctx.beginPath()
            ctx.moveTo(6, 4.2)
            ctx.lineTo(18, 4.2)
            ctx.lineTo(18, 15.2)
            ctx.lineTo(12, 20.2)
            ctx.lineTo(6, 15.2)
            ctx.closePath()
            ctx.stroke()
            ctx.fillStyle = c2
            ctx.font = "bold 9px sans-serif"
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillText("E", 12, 11.2)
        } else if (glyph === "amazon") {
            ctx.fillStyle = c1
            ctx.font = "bold 11px sans-serif"
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillText("a", 12, 10.0)
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.arc(12, 11.2, 6.2, Math.PI * 0.2, Math.PI * 0.8)
            ctx.stroke()
        } else if (glyph === "psremote") {
            ctx.fillStyle = c1
            ctx.font = "bold 9px sans-serif"
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillText("PS", 12, 12.2)
        } else if (glyph === "xboxgp") {
            ctx.strokeStyle = c1
            ctx.beginPath()
            ctx.arc(12, 12, 8.2, 0, Math.PI * 2)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(7.4, 7.6)
            ctx.lineTo(16.6, 16.4)
            ctx.moveTo(16.6, 7.6)
            ctx.lineTo(7.4, 16.4)
            ctx.stroke()
        } else if (glyph === "update" || glyph === "refresh") {
            ctx.beginPath()
            ctx.arc(12, 12, 7.2, -Math.PI * 0.15, Math.PI * 1.45, false)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(12.6, 3.6)
            ctx.lineTo(16.6, 4.8)
            ctx.lineTo(14.5, 8.4)
            ctx.stroke()
        } else if (glyph === "legacy") {
            ctx.beginPath()
            ctx.moveTo(9, 7.5)
            ctx.lineTo(4.5, 11.5)
            ctx.lineTo(9, 15.5)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(4.8, 11.5)
            ctx.lineTo(14.5, 11.5)
            ctx.arc(14.5, 15, 3.5, -Math.PI / 2, Math.PI / 2, false)
            ctx.lineTo(11, 18.5)
            ctx.stroke()
        } else if (glyph === "camera" || glyph === "screenshot") {
            ctx.beginPath()
            ctx.roundedRect(2.8, 6.8, 18.4, 13.0, 2.4, 2.4)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(8.0, 6.8)
            ctx.lineTo(9.6, 4.0)
            ctx.lineTo(14.4, 4.0)
            ctx.lineTo(16.0, 6.8)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.arc(12.0, 13.3, 3.6, 0, Math.PI * 2)
            ctx.stroke()
        } else if (glyph === "quick_guide" || glyph === "sliders") {
            ctx.strokeStyle = c1
            ctx.beginPath()
            ctx.moveTo(4.0, 7.0); ctx.lineTo(20.0, 7.0)
            ctx.moveTo(4.0, 12.0); ctx.lineTo(20.0, 12.0)
            ctx.moveTo(4.0, 17.0); ctx.lineTo(20.0, 17.0)
            ctx.stroke()
            ctx.fillStyle = c2
            ctx.beginPath(); ctx.arc(9.0, 7.0, 2.2, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(15.5, 12.0, 2.2, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(10.5, 17.0, 2.2, 0, Math.PI * 2); ctx.fill()
        } else if (glyph === "touchpad") {
            ctx.beginPath()
            ctx.roundedRect(3.0, 4.2, 18.0, 15.6, 2.2, 2.2)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(3.0, 14.8); ctx.lineTo(21.0, 14.8)
            ctx.moveTo(12.0, 14.8); ctx.lineTo(12.0, 19.8)
            ctx.stroke()
        } else if (glyph === "mouse" || glyph === "mouse_mode") {
            ctx.beginPath()
            ctx.roundedRect(6.4, 2.8, 11.2, 18.4, 5.6, 5.6)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(12.0, 6.4); ctx.lineTo(12.0, 10.2)
            ctx.stroke()
        } else if (glyph === "shield" || glyph === "surfshark" || glyph === "vpn") {
            ctx.beginPath()
            ctx.moveTo(12.0, 2.8)
            ctx.lineTo(19.6, 6.0)
            ctx.lineTo(19.6, 11.6)
            ctx.lineTo(16.2, 17.6)
            ctx.lineTo(12.0, 21.0)
            ctx.lineTo(7.8, 17.6)
            ctx.lineTo(4.4, 11.6)
            ctx.lineTo(4.4, 6.0)
            ctx.closePath()
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(8.8, 12.2)
            ctx.lineTo(11.1, 14.6)
            ctx.lineTo(15.6, 9.6)
            ctx.stroke()
        } else if (glyph === "calculator") {
            ctx.beginPath()
            ctx.roundedRect(4.5, 2.6, 15.0, 18.8, 2.4, 2.4)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(8.2, 6.8); ctx.lineTo(15.8, 6.8)
            ctx.stroke()
            ctx.fillStyle = c2
            ctx.beginPath(); ctx.arc(9.0, 11.8, 1.0, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(12.0, 11.8, 1.0, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(15.0, 11.8, 1.0, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(9.0, 15.2, 1.0, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(12.0, 15.2, 1.0, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(15.0, 15.2, 1.0, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(9.0, 18.2, 1.0, 0, Math.PI * 2); ctx.fill()
            ctx.beginPath(); ctx.arc(15.0, 18.2, 1.0, 0, Math.PI * 2); ctx.fill()
        } else if (glyph === "keyboard" || glyph === "osk") {
            ctx.beginPath()
            ctx.roundedRect(2.6, 5.2, 18.8, 13.6, 2.2, 2.2)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(6.4, 9.6); ctx.lineTo(8.2, 9.6)
            ctx.moveTo(10.8, 9.6); ctx.lineTo(13.2, 9.6)
            ctx.moveTo(15.8, 9.6); ctx.lineTo(17.6, 9.6)
            ctx.moveTo(6.4, 13.0); ctx.lineTo(9.0, 13.0)
            ctx.moveTo(11.4, 13.0); ctx.lineTo(17.6, 13.0)
            ctx.moveTo(8.2, 16.0); ctx.lineTo(15.8, 16.0)
            ctx.stroke()
        }
        ctx.restore()
    }
}
