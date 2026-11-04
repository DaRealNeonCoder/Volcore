# Volcore sandbox VM image.
#
# Built with Docker, exported as a plain rootfs tarball, then imported by the
# desktop app as a dedicated WSL2 distro ("Volcore"). Nothing exotic: Debian
# stable + podman/crun/netavark/nftables from Debian's own repos, plus the
# NVIDIA container toolkit from NVIDIA's signed apt repo for GPU jobs.
#
# Build with sandbox/build.ps1; don't export by hand, the build
# script also records the hashes the desktop app checks.

FROM docker.io/library/debian:trixie-slim@sha256:f6b08b09a05725f9431502d3b5714f5c4576e82c1a84fa1debe0c24a7e0c3ec4

ARG NVIDIA_CTK_VERSION=1.20.1-1

ENV DEBIAN_FRONTEND=noninteractive

RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        ca-certificates curl gnupg \
        podman crun netavark aardvark-dns catatonit \
        nftables tar coreutils util-linux procps; \
    # NVIDIA container toolkit (CDI support for WSL GPUs), from NVIDIA's
    # signed repository.
    curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey \
        | gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg; \
    curl -fsSL https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list \
        | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
        > /etc/apt/sources.list.d/nvidia-container-toolkit.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        nvidia-container-toolkit-base=${NVIDIA_CTK_VERSION}; \
    # Nothing in the VM needs these after build.
    apt-get purge -y --auto-remove curl gnupg; \
    rm -rf /var/lib/apt/lists/* /var/cache/apt/* /usr/share/doc/* /usr/share/man/*; \
    # Sub-ID ranges for podman --userns=auto: every job gets its own
    # unprivileged UID/GID range, so root in a container is nobody on the VM.
    useradd --system --no-create-home --shell /usr/sbin/nologin containers; \
    echo "containers:1000000:1000000000" > /etc/subuid; \
    echo "containers:1000000:1000000000" > /etc/subgid; \
    # Debian ships aliases that map short names ("python") to registries;
    # only fully-qualified, digest-pinned images are allowed here.
    rm -rf /etc/containers/registries.conf.d; \
    # No passwords, no login users besides root (which WSL enters directly).
    passwd -l root

COPY rootfs/ /

RUN set -eux; \
    chmod 0755 /usr/local/sbin/volcore-run /usr/local/sbin/volcore-boot; \
    chmod 0644 /etc/wsl.conf /etc/volcore/firewall.nft /etc/containers/*.conf \
        /etc/containers/policy.json /etc/profile.d/00-volcore-guard.sh /etc/bash.bashrc; \
    test -f /usr/share/containers/seccomp.json
