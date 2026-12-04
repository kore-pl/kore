package pluginapi

import "testing"

// TestRuntimePurgeOpPackageRemove 锁定运行时回滚：包名必须来自受控闭集。
func TestRuntimePurgeOpPackageRemove(t *testing.T) {
	op, err := RuntimePurgeOp(PurgeKindPackageRemove, []string{"mysql-server"})
	if err != nil {
		t.Fatalf("合法包名应生成回滚操作: %v", err)
	}
	if op.Kind != PurgeKindPackageRemove || len(op.Args) != 1 || op.Args[0] != "mysql-server" {
		t.Fatalf("回滚操作错误: %+v", op)
	}
	invalid := [][]string{
		nil,
		{"openssh-server"},
		{"mysql-server", "mariadb-server"},
		{""},
	}
	for _, args := range invalid {
		if _, err := RuntimePurgeOp(PurgeKindPackageRemove, args); err == nil {
			t.Fatalf("非法参数应拒绝: %v", args)
		}
	}
	if _, err := RuntimePurgeOp("shell.run", []string{"mysql-server"}); err == nil {
		t.Fatal("未知 purge_kind 应拒绝")
	}
}

// TestValidateRootActionPurgeKind 锁定声明面的互斥与约束。
func TestValidateRootActionPurgeKind(t *testing.T) {
	base := RootAction{
		ID: "pkg-apt-install", Argv: []string{"apt-get", "install", "-y", "--no-install-recommends"},
		TimeoutS: 300, WritesHost: true, Target: "数据库软件包",
		PurgeKind: PurgeKindPackageRemove,
	}
	if err := ValidateRootAction(base); err != nil {
		t.Fatalf("合法 purge_kind 声明应通过: %v", err)
	}

	noWrites := base
	noWrites.WritesHost = false
	if err := ValidateRootAction(noWrites); err == nil {
		t.Fatal("purge_kind 未绑定 writes_host 应拒绝")
	}

	conflict := base
	conflict.PurgeOp = &PurgeOp{Kind: PurgeKindFileRemove, Args: []string{"/tmp/x"}}
	if err := ValidateRootAction(conflict); err == nil {
		t.Fatal("purge_kind 与 purge_op 同时出现应拒绝")
	}

	unknown := base
	unknown.PurgeKind = "shell.run"
	if err := ValidateRootAction(unknown); err == nil {
		t.Fatal("未知 purge_kind 应拒绝")
	}
}
