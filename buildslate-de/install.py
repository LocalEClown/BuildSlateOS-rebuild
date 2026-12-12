#!/usr/bin/env python3
# Fallback installer: same as double-clicking "Install Launcher".
import os
import runpy
import sys

here = os.path.dirname(os.path.abspath(__file__))
sys.argv = [os.path.join(here, "launcher.py"), "--install"]
runpy.run_path(sys.argv[0], run_name="__main__")
