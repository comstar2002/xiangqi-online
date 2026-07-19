# 部署脚本：通过 SSH 在阿里云服务器上部署象棋（分阶段执行）
import sys
import paramiko

HOST = "8.134.200.64"
USER = "root"
PASSWORD = "Lwr@168899"

STAGES = {
    "check": [
        ("uname -a && cat /etc/os-release | head -2", 30),
        ("node --version 2>/dev/null; npm --version 2>/dev/null; git --version 2>/dev/null; echo '---'", 30),
    ],
    "install": [
        ("apt-get update -y", 240),
        ("DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs npm git", 280),
        ("node --version && npm --version && git --version", 30),
    ],
    "deploy": [
        ("npm config set registry https://registry.npmmirror.com", 30),
        ("cd /root && (test -d xiangqi-online && cd xiangqi-online && git pull || git clone https://github.com/comstar2002/xiangqi-online.git)", 120),
        ("cd /root/xiangqi-online && npm install --omit=dev", 180),
        (
            "cat > /etc/systemd/system/xiangqi.service << 'EOF'\n"
            "[Unit]\n"
            "Description=Xiangqi online chess server\n"
            "After=network.target\n\n"
            "[Service]\n"
            "WorkingDirectory=/root/xiangqi-online\n"
            "Environment=PORT=80\n"
            "ExecStart=/usr/bin/node server.js\n"
            "Restart=always\n"
            "RestartSec=3\n\n"
            "[Install]\n"
            "WantedBy=multi-user.target\n"
            "EOF",
            30,
        ),
        ("systemctl daemon-reload && systemctl enable --now xiangqi && sleep 2 && systemctl is-active xiangqi", 40),
        ("curl -s -o /dev/null -w '本机访问状态: %{http_code}\\n' http://127.0.0.1/", 30),
        ("ss -tlnp | grep -E ':(80|22)' || netstat -tlnp | grep -E ':(80|22)'", 30),
    ],
    "update": [
        ("cd /root/xiangqi-online && git pull", 120),
        ("systemctl restart xiangqi && sleep 2 && systemctl is-active xiangqi", 40),
        ("curl -s -o /dev/null -w '本机访问状态: %{http_code}\\n' http://127.0.0.1/", 30),
        ("curl -s http://127.0.0.1/gomoku.js | head -c 60", 30),
    ],
}


def main():
    stage = sys.argv[1]
    cmds = STAGES[stage]
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, username=USER, password=PASSWORD, timeout=20, banner_timeout=20, auth_timeout=20)
    print(f"已连接 {HOST}")
    for cmd, timeout in cmds:
        print(f"\n>>> {cmd[:90]}{'...' if len(cmd) > 90 else ''}")
        stdin, stdout, stderr = client.exec_command(cmd, timeout=timeout)
        out = stdout.read().decode("utf-8", "replace").strip()
        err = stderr.read().decode("utf-8", "replace").strip()
        code = stdout.channel.recv_exit_status()
        if out:
            print(out[:1500])
        if err:
            print("[stderr]", err[:500])
        print(f"[exit {code}]")
        if code != 0 and stage != "check":
            print("命令失败，中止")
            sys.exit(1)
    client.close()
    print("\n阶段完成:", stage)


if __name__ == "__main__":
    main()
