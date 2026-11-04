# System-wide bashrc for the Volcore sandbox. Non-login interactive shells
# (e.g. `wsl -d Volcore` with some launchers) also hit the guard.
[ -z "$PS1" ] && return
. /etc/profile.d/00-volcore-guard.sh
PS1='volcore-sandbox# '
