@echo off
REM Windows entry point when `python` on PATH is broken or missing.
py -3.12 "%~dp0launch.py" %*
