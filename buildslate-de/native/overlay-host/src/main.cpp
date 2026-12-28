// BuildSlateOS Native v0.9.18 — Tiny C++ LayerShellQt Overlay Helper
//
// Strictly isolated to Wayland layer-shell windows so all services and the
// main shell remain pure Python/PySide6.
//
// Hard-won KWin Wayland rules:
// - LayerOverlay + exclusiveZone = -1
// - KeyboardInteractivityOnDemand ONLY while interactive/open
// - KeyboardInteractivityNone + Qt::WindowTransparentForInput when closed
//   (click-through, empty input region) — NEVER KeyboardInteractivityExclusive.

#include <QCommandLineOption>
#include <QCommandLineParser>
#include <QCoreApplication>
#include <QDir>
#include <QFileInfo>
#include <QGuiApplication>
#include <QMargins>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickWindow>
#include <QScreen>
#include <QSize>
#include <QTimer>
#include <QUrl>

#include <LayerShellQt/Shell>
#include <LayerShellQt/Window>

static QString findTestOverlayQml(const QString &overridePath) {
    if (!overridePath.isEmpty() && QFileInfo::exists(overridePath)) {
        return overridePath;
    }
    const QString appDir = QCoreApplication::applicationDirPath();
    const QStringList candidates = {
        appDir + QStringLiteral("/../qml/TestOverlay.qml"),
        appDir + QStringLiteral("/../overlay-host/qml/TestOverlay.qml"),
        appDir + QStringLiteral("/../share/buildslate-overlay-host/qml/TestOverlay.qml"),
        QStringLiteral("/opt/buildslate-de/native/overlay-host/qml/TestOverlay.qml"),
        QStringLiteral("/opt/buildslate-native/overlay-host/qml/TestOverlay.qml"),
        QStringLiteral("/opt/buildslate-native/share/buildslate-overlay-host/qml/TestOverlay.qml"),
    };
    for (const QString &path : candidates) {
        if (QFileInfo::exists(path)) {
            return path;
        }
    }
    return QString();
}

int main(int argc, char *argv[]) {
    // Must be called before QGuiApplication creates Wayland surfaces.
    LayerShellQt::Shell::useLayerShell();

    QGuiApplication app(argc, argv);
    app.setApplicationName(QStringLiteral("buildslate-overlay-host"));
    app.setApplicationVersion(QStringLiteral("0.9.18"));

    QCommandLineParser parser;
    parser.setApplicationDescription(QStringLiteral("BuildSlateOS Native LayerShellQt overlay helper (Phase N0-B)"));
    parser.addHelpOption();
    parser.addVersionOption();

    QCommandLineOption testOption(QStringLiteral("test-overlay"), QStringLiteral("Show the Phase N0-B proof overlay on the Wayland Overlay layer."));
    QCommandLineOption interactiveOption(QStringLiteral("interactive"), QStringLiteral("Use OnDemand keyboard focus instead of click-through (never Exclusive)."));
    QCommandLineOption durationOption(QStringLiteral("duration"), QStringLiteral("Auto-close after N seconds (default 10, 0 = stay open)."), QStringLiteral("seconds"), QStringLiteral("10"));
    QCommandLineOption qmlOption(QStringLiteral("qml"), QStringLiteral("Explicit path to TestOverlay.qml."), QStringLiteral("path"));

    parser.addOption(testOption);
    parser.addOption(interactiveOption);
    parser.addOption(durationOption);
    parser.addOption(qmlOption);
    parser.process(app);

    const bool interactive = parser.isSet(interactiveOption);
    const int durationSec = qMax(0, parser.value(durationOption).toInt());

    const QString qmlPath = findTestOverlayQml(parser.value(qmlOption));
    if (qmlPath.isEmpty()) {
        qCritical("TestOverlay.qml not found. Pass --qml=<path> or install via CMake.");
        return 1;
    }

    QQmlApplicationEngine engine;
    engine.rootContext()->setContextProperty(QStringLiteral("overlayInteractive"), interactive);
    engine.rootContext()->setContextProperty(QStringLiteral("overlayDurationSec"), durationSec);
    engine.load(QUrl::fromLocalFile(qmlPath));

    if (engine.rootObjects().isEmpty()) {
        qCritical("Failed to load TestOverlay.qml from %s", qPrintable(qmlPath));
        return 1;
    }

    auto *quickWin = qobject_cast<QQuickWindow *>(engine.rootObjects().constFirst());
    if (!quickWin) {
        qCritical("Root QML object is not a QQuickWindow.");
        return 1;
    }

    if (QGuiApplication::platformName() != QStringLiteral("wayland")) {
        qCritical("buildslate-overlay-host requires Wayland (got platform '%s'). Set QT_QPA_PLATFORM=wayland.",
                  qPrintable(QGuiApplication::platformName()));
        return 2;
    }

    // Apply click-through flag before mapping when non-interactive (closed/HUD mode)
    if (!interactive) {
        quickWin->setFlag(Qt::WindowTransparentForInput, true);
    }
    quickWin->setColor(Qt::transparent);

    const QSize overlaySize(380, 92);
    quickWin->resize(overlaySize);
    if (QScreen *primary = QGuiApplication::primaryScreen()) {
        quickWin->setScreen(primary);
    }

    auto *lsWin = LayerShellQt::Window::get(quickWin);
    if (!lsWin) {
        qCritical("LayerShellQt::Window::get returned null — layer-shell protocol unavailable in this compositor.");
        return 3;
    }

    lsWin->setLayer(LayerShellQt::Window::LayerOverlay);
    lsWin->setExclusiveZone(-1);
    lsWin->setScope(QStringLiteral("buildslate-overlay-test"));
    lsWin->setAnchors(LayerShellQt::Window::Anchors(
        LayerShellQt::Window::AnchorTop | LayerShellQt::Window::AnchorRight));
    lsWin->setMargins(QMargins(24, 24, 24, 24));
    lsWin->setDesiredSize(overlaySize);
    // Never use KeyboardInteractivityExclusive on KWin.
    lsWin->setKeyboardInteractivity(
        interactive
            ? LayerShellQt::Window::KeyboardInteractivityOnDemand
            : LayerShellQt::Window::KeyboardInteractivityNone);

    quickWin->show();

    if (durationSec > 0) {
        QTimer::singleShot(durationSec * 1000, &app, &QCoreApplication::quit);
    }

    return app.exec();
}
