package olt

import (
	"context"
	"strings"
	"testing"
)

func TestNewOLTDriver_ZTE_RealFailClosedAndCLI(t *testing.T) {
	o := &OLT{
		Vendor:    "zte",
		Host:      "10.255.255.1",
		Port:      161,
		Community: "public",
	}

	driver, err := NewOLTDriver(o)
	if err != nil {
		t.Fatalf("Failed to create driver: %v", err)
	}
	if _, ok := driver.(*ZTEDriver); !ok {
		t.Errorf("Expected driver of type *ZTEDriver, got %T", driver)
	}

	// Verify vendor CLI generation for ZTE C300/C320
	cli := driver.BuildProvisionCLI(&ProvisionONTRequest{
		OltID:      "olt-1",
		PONPort:    "1/1/1",
		ONTIndex:   "5",
		Serial:     "ZTEGC0001234",
		Profile:    "LINE-30M",
		VlanID:     210,
		Subscriber: "CUST-0001",
	})
	if !strings.Contains(cli, "gpon-olt_1/1/1") || !strings.Contains(cli, "ZTEGC0001234") || !strings.Contains(cli, "vlan 210") {
		t.Fatalf("Unexpected ZTE CLI script:\n%s", cli)
	}

	// Unreachable host must fail honestly (zero mock ports — GO-04)
	ctx := context.Background()
	if online, pingErr := driver.Ping(ctx); online || pingErr == nil {
		t.Errorf("Expected unreachable OLT Ping to fail honestly, got online=%v err=%v", online, pingErr)
	}
}

func TestNewOLTDriver_Huawei_CLI(t *testing.T) {
	o := &OLT{
		Vendor:    "huawei",
		Host:      "10.255.255.2",
		Port:      161,
		Community: "public",
	}

	driver, err := NewOLTDriver(o)
	if err != nil {
		t.Fatalf("Failed to create driver: %v", err)
	}
	if _, ok := driver.(*HuaweiDriver); !ok {
		t.Errorf("Expected driver of type *HuaweiDriver, got %T", driver)
	}

	cli := driver.BuildProvisionCLI(&ProvisionONTRequest{
		OltID:          "olt-2",
		PONPort:        "0/1/3",
		ONTIndex:       "12",
		Serial:         "HWTC11223344",
		Profile:        "LINE-50M",
		ServiceProfile: "SRV-50M",
		VlanID:         300,
		Subscriber:     "CUST-0002",
	})
	if !strings.Contains(cli, "interface gpon 0/1") || !strings.Contains(cli, "sn-auth HWTC11223344") || !strings.Contains(cli, "service-port vlan 300") {
		t.Fatalf("Unexpected Huawei CLI script:\n%s", cli)
	}
}

func TestNewOLTDriver_Unsupported(t *testing.T) {
	o := &OLT{
		Vendor: "invalid",
	}
	_, err := NewOLTDriver(o)
	if err == nil {
		t.Errorf("Expected error for unsupported vendor, got nil")
	}
}
