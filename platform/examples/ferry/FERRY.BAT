@echo off
if exist BANK.TXT goto display
echo West landing>BANK.TXT
:display
cls
type RIVER.TXT
type BANK.TXT
