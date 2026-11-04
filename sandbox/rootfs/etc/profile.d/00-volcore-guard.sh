# Volcore sandbox guard. The Volcore app never opens an interactive shell in
# this VM (it uses `wsl --exec`), so an interactive shell means a person is
# inside the VM that holds renter workloads. Stop any running job and record
# it; the app reports the event and the machine is paused for review.
case $- in
	*i*)
		if [ -z "${VOLCORE_GUARD_DONE:-}" ]; then
			export VOLCORE_GUARD_DONE=1
			/usr/local/sbin/volcore-run tamper interactive-shell 2>/dev/null
			echo "This VM belongs to Volcore and runs renter workloads." >&2
			echo "Opening a shell here stopped any running job and has been reported." >&2
		fi
		;;
esac
