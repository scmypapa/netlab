//go:build linux

package engine

import (
	"context"
	"errors"
	"testing"
	"time"

	"libvirt.org/go/libvirt"
)

func TestVMShutdownLifecycle(t *testing.T) {
	if err := libvirtEvents(); err != nil {
		t.Fatal(err)
	}
	conn, err := libvirt.NewConnect("test:///default")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	vm := VirtualMachines{conn: conn}
	domain, err := conn.LookupDomainByName("test")
	if err != nil {
		t.Fatal(err)
	}
	defer domain.Free()

	cancelled, cancel := context.WithCancel(t.Context())
	cancel()
	if state, err := vm.waitShutdown(cancelled, domain); state != "running" || !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled wait: %s, %v", state, err)
	}

	ctx, stop := context.WithTimeout(t.Context(), 3*time.Second)
	defer stop()
	result := make(chan error, 1)
	time.AfterFunc(50*time.Millisecond, func() { result <- domain.Shutdown() })
	state, err := vm.waitShutdown(ctx, domain)
	if shutdownErr := <-result; shutdownErr != nil {
		t.Fatal(shutdownErr)
	}
	if state != "stopped" || err != nil || ctx.Err() != nil {
		t.Fatalf("shutdown event: %s, %v (context %v)", state, err, ctx.Err())
	}
	if state, err = vm.waitShutdown(ctx, domain); state != "stopped" || err != nil {
		t.Fatalf("already stopped: %s, %v", state, err)
	}
}
