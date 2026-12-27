cmake_minimum_required(VERSION 3.22)
project(buildslate-overlay-host VERSION 0.9.13 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 REQUIRED COMPONENTS Core Gui Qml Quick)
find_package(LayerShellQt REQUIRED)

add_executable(buildslate-overlay-host
    src/main.cpp
)

target_link_libraries(buildslate-overlay-host
    PRIVATE
        Qt6::Core
        Qt6::Gui
        Qt6::Qml
        Qt6::Quick
        LayerShellQt::Interface
)

install(TARGETS buildslate-overlay-host RUNTIME DESTINATION bin)
install(DIRECTORY qml/ DESTINATION share/buildslate-overlay-host/qml)
