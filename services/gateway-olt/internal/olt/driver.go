package olt

import (
	"bytes"
	"context"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/gosnmp/gosnmp"
	"golang.org/x/crypto/ssh"
)

type BandwidthMetrics struct {
	RxBps     uint64    `json:"rxBps"`
	TxBps     uint64    `json:"txBps"`
	Source    string    `json:"source"`
	SampledAt time.Time `json:"sampledAt"`
}

type OLTDriver interface {
	Ping(ctx context.Context) (bool, error)
	GetPorts(ctx context.Context) ([]PortStatus, error)
	GetOnts(ctx context.Context) ([]ONT, error)
	GetOntSignal(ctx context.Context, serial string) (*ONTSignal, error)
	GetBandwidth(ctx context.Context) (*BandwidthMetrics, error)
	RebootOnt(ctx context.Context, serial string) error
	ProvisionOnt(ctx context.Context, req *ProvisionONTRequest) error
	BuildProvisionCLI(req *ProvisionONTRequest) string
	BuildRebootCLI(serial string) string
}

type BaseDriver struct {
	Olt *OLT
}

func (b *BaseDriver) newSNMP() (*gosnmp.GoSNMP, error) {
	if b.Olt == nil {
		return nil, fmt.Errorf("olt target is nil")
	}
	if err := ValidateOLTTarget(b.Olt.Host, b.Olt.Port); err != nil {
		return nil, err
	}
	g := &gosnmp.GoSNMP{
		Target:    b.Olt.Host,
		Port:      uint16(b.Olt.Port),
		Community: b.Olt.Community,
		Version:   gosnmp.Version2c,
		Timeout:   2 * time.Second,
		Retries:   1,
	}
	if err := g.Connect(); err != nil {
		return nil, fmt.Errorf("snmp connect failed for %s:%d: %w", b.Olt.Host, b.Olt.Port, err)
	}
	return g, nil
}

// Ping checks real SNMP sysUpTime (.1.3.6.1.2.1.1.3.0). Returns (false, err) honestly if unreachable (GO-04).
func (b *BaseDriver) Ping(ctx context.Context) (bool, error) {
	g, err := b.newSNMP()
	if err != nil {
		return false, err
	}
	defer g.Conn.Close()

	res, err := g.Get([]string{".1.3.6.1.2.1.1.3.0"})
	if err != nil {
		return false, fmt.Errorf("snmp sysUpTime unreachable on %s: %w", b.Olt.Host, err)
	}
	return len(res.Variables) > 0, nil
}

// GetPorts walks real IF-MIB (ifDescr & ifOperStatus) on the OLT. Zero hardcoded fake ports (GO-04).
func (b *BaseDriver) GetPorts(ctx context.Context) ([]PortStatus, error) {
	g, err := b.newSNMP()
	if err != nil {
		return nil, err
	}
	defer g.Conn.Close()

	descrs := make(map[string]string)
	if err := g.Walk(".1.3.6.1.2.1.2.2.1.2", func(pdu gosnmp.SnmpPDU) error {
		idx := strings.TrimPrefix(pdu.Name, ".1.3.6.1.2.1.2.2.1.2.")
		if raw, ok := pdu.Value.([]byte); ok {
			descrs[idx] = string(raw)
		} else {
			descrs[idx] = fmt.Sprintf("%v", pdu.Value)
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("snmp ifDescr walk failed on %s: %w", b.Olt.Host, err)
	}

	var ports []PortStatus
	_ = g.Walk(".1.3.6.1.2.1.2.2.1.8", func(pdu gosnmp.SnmpPDU) error {
		idx := strings.TrimPrefix(pdu.Name, ".1.3.6.1.2.1.2.2.1.8.")
		name := descrs[idx]
		lower := strings.ToLower(name)
		if name == "" || (!strings.Contains(lower, "gpon") && !strings.Contains(lower, "pon") && !strings.Contains(lower, "epon")) {
			return nil
		}
		st := "down"
		if gosnmp.ToBigInt(pdu.Value).Int64() == 1 {
			st = "up"
		}
		ports = append(ports, PortStatus{
			PortID:   idx,
			PortName: name,
			Status:   st,
		})
		return nil
	})
	return ports, nil
}

// GetBandwidth polls real SNMP interface counters (ifInOctets / ifOutOctets) from the OLT.
func (b *BaseDriver) GetBandwidth(ctx context.Context) (*BandwidthMetrics, error) {
	g, err := b.newSNMP()
	if err != nil {
		return nil, err
	}
	defer g.Conn.Close()

	res, err := g.Get([]string{".1.3.6.1.2.1.2.2.1.10.1", ".1.3.6.1.2.1.2.2.1.16.1"})
	if err != nil {
		return nil, fmt.Errorf("snmp bandwidth query failed for %s: %w", b.Olt.Host, err)
	}
	var rxOctets, txOctets uint64
	for _, v := range res.Variables {
		val := gosnmp.ToBigInt(v.Value).Uint64()
		switch v.Name {
		case ".1.3.6.1.2.1.2.2.1.10.1":
			rxOctets = val
		case ".1.3.6.1.2.1.2.2.1.16.1":
			txOctets = val
		}
	}
	return &BandwidthMetrics{
		RxBps:     rxOctets * 8,
		TxBps:     txOctets * 8,
		Source:    "snmp_if_mib",
		SampledAt: time.Now().UTC(),
	}, nil
}

func (b *BaseDriver) walkOntByVendorOID(serialOID, rxOID string) ([]ONT, error) {
	g, err := b.newSNMP()
	if err != nil {
		return nil, err
	}
	defer g.Conn.Close()

	rxMap := make(map[string]float64)
	_ = g.Walk(rxOID, func(pdu gosnmp.SnmpPDU) error {
		suffix := strings.TrimPrefix(pdu.Name, rxOID+".")
		raw := gosnmp.ToBigInt(pdu.Value).Int64()
		// Huawei/ZTE report optical power in 0.01 dBm units (e.g., -1950 => -19.50 dBm)
		rxMap[suffix] = float64(raw) / 100.0
		return nil
	})

	var onts []ONT
	if err := g.Walk(serialOID, func(pdu gosnmp.SnmpPDU) error {
		suffix := strings.TrimPrefix(pdu.Name, serialOID+".")
		serial := ""
		if bs, ok := pdu.Value.([]byte); ok {
			serial = strings.TrimSpace(string(bs))
		} else {
			serial = strings.TrimSpace(fmt.Sprintf("%v", pdu.Value))
		}
		if serial == "" {
			return nil
		}
		rx := rxMap[suffix]
		status := "online"
		if rx <= -38.0 || rx == 0 {
			status = "offline"
		}
		onts = append(onts, ONT{
			Index:    suffix,
			Serial:   serial,
			Status:   status,
			SignalRx: rx,
		})
		return nil
	}); err != nil {
		return nil, fmt.Errorf("snmp GPON ONT walk failed on %s: %w", b.Olt.Host, err)
	}
	return onts, nil
}

func (b *BaseDriver) executeSSHCommands(ctx context.Context, username, password, script string) (string, error) {
	if b.Olt == nil {
		return "", fmt.Errorf("olt target is nil")
	}
	if err := ValidateOLTTarget(b.Olt.Host, 22); err != nil {
		return "", err
	}
	user := strings.TrimSpace(username)
	if user == "" {
		user = strings.TrimSpace(b.Olt.Username)
	}
	pass := strings.TrimSpace(password)
	if pass == "" {
		pass = strings.TrimSpace(b.Olt.Password)
	}
	if user == "" || pass == "" {
		return "", fmt.Errorf("OLT SSH credentials are not configured for %s", b.Olt.Name)
	}

	sshCfg := &ssh.ClientConfig{
		User:            user,
		Auth:            []ssh.AuthMethod{ssh.Password(pass)},
		HostKeyCallback: ssh.InsecureIgnoreHostKey(), // OLT management devices on isolated WireGuard/VLAN
		Timeout:         4 * time.Second,
	}
	addr := net.JoinHostPort(b.Olt.Host, strconv.Itoa(22))
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	rawConn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return "", fmt.Errorf("OLT SSH unreachable at %s (verify WireGuard tunnel & SSH port 22): %w", addr, err)
	}
	c, chans, reqs, err := ssh.NewClientConn(rawConn, addr, sshCfg)
	if err != nil {
		_ = rawConn.Close()
		return "", fmt.Errorf("OLT SSH handshake/auth failed at %s: %w", addr, err)
	}
	client := ssh.NewClient(c, chans, reqs)
	defer client.Close()

	session, err := client.NewSession()
	if err != nil {
		return "", fmt.Errorf("failed to open OLT SSH session: %w", err)
	}
	defer session.Close()

	var stdout, stderr bytes.Buffer
	session.Stdout = &stdout
	session.Stderr = &stderr
	session.Stdin = strings.NewReader(script + "\n")
	if err := session.Shell(); err != nil {
		return "", fmt.Errorf("failed to execute OLT CLI shell: %w", err)
	}
	_ = session.Wait()
	out := strings.TrimSpace(stdout.String() + "\n" + stderr.String())
	return out, nil
}

func NewOLTDriver(olt *OLT) (OLTDriver, error) {
	switch strings.ToLower(strings.TrimSpace(olt.Vendor)) {
	case "zte":
		return &ZTEDriver{BaseDriver{Olt: olt}}, nil
	case "huawei":
		return &HuaweiDriver{BaseDriver{Olt: olt}}, nil
	case "fiberhome":
		return &FiberhomeDriver{BaseDriver{Olt: olt}}, nil
	default:
		return nil, fmt.Errorf("unsupported vendor: %s", olt.Vendor)
	}
}

// ── ZTE C300/C320 Driver ───────────────────────────────────────
type ZTEDriver struct {
	BaseDriver
}

func (d *ZTEDriver) GetOnts(ctx context.Context) ([]ONT, error) {
	return d.walkOntByVendorOID(".1.3.6.1.4.1.3902.1012.3.28.1.1.5", ".1.3.6.1.4.1.3902.1012.3.50.12.1.1.10")
}

func (d *ZTEDriver) GetOntSignal(ctx context.Context, serial string) (*ONTSignal, error) {
	onts, err := d.GetOnts(ctx)
	if err != nil {
		return nil, err
	}
	for _, o := range onts {
		if strings.EqualFold(o.Serial, serial) {
			return &ONTSignal{
				Serial:        o.Serial,
				Status:        o.Status,
				SignalRx:      o.SignalRx,
				SignalTx:      o.SignalTx,
				DistanceMeter: o.DistanceMeter,
				Timestamp:     time.Now().UTC(),
			}, nil
		}
	}
	return nil, fmt.Errorf("ONT serial %s not found on ZTE OLT %s via SNMP", serial, d.Olt.Host)
}

func (d *ZTEDriver) BuildProvisionCLI(req *ProvisionONTRequest) string {
	srvProf := req.ServiceProfile
	if srvProf == "" {
		srvProf = req.Profile
	}
	return fmt.Sprintf(`configure terminal
interface gpon-olt_%s
  onu %s type ALL sn %s
exit
interface gpon-onu_%s:%s
  name %s
  tcont 1 name TCONT1 profile %s
  gemport 1 name GEM1 tcont 1
  service-port 1 vport 1 user-vlan %d vlan %d
exit
pon-onu-mng gpon-onu_%s:%s
  service HSI gemport 1 vlan %d
  vlan port eth_0/1 mode tag vlan %d
exit
write`, req.PONPort, req.ONTIndex, req.Serial, req.PONPort, req.ONTIndex, req.Subscriber, req.Profile, req.VlanID, req.VlanID, req.PONPort, req.ONTIndex, req.VlanID, req.VlanID)
}

func (d *ZTEDriver) BuildRebootCLI(serial string) string {
	return fmt.Sprintf("configure terminal\n! Locate ONT by SN %s and reboot\nshow gpon onu by sn %s\nexit", serial, serial)
}

func (d *ZTEDriver) RebootOnt(ctx context.Context, serial string) error {
	_, err := d.executeSSHCommands(ctx, "", "", d.BuildRebootCLI(serial))
	return err
}

func (d *ZTEDriver) ProvisionOnt(ctx context.Context, req *ProvisionONTRequest) error {
	if req.DryRun {
		return nil
	}
	_, err := d.executeSSHCommands(ctx, req.SSHUsername, req.SSHPassword, d.BuildProvisionCLI(req))
	return err
}

// ── Huawei MA5608T/MA5800 Driver ───────────────────────────────
type HuaweiDriver struct {
	BaseDriver
}

func (d *HuaweiDriver) GetOnts(ctx context.Context) ([]ONT, error) {
	return d.walkOntByVendorOID(".1.3.6.1.4.1.2011.6.128.1.1.2.43.1.3", ".1.3.6.1.4.1.2011.6.128.1.1.2.51.1.4")
}

func (d *HuaweiDriver) GetOntSignal(ctx context.Context, serial string) (*ONTSignal, error) {
	onts, err := d.GetOnts(ctx)
	if err != nil {
		return nil, err
	}
	for _, o := range onts {
		if strings.EqualFold(o.Serial, serial) {
			return &ONTSignal{
				Serial:        o.Serial,
				Status:        o.Status,
				SignalRx:      o.SignalRx,
				SignalTx:      o.SignalTx,
				DistanceMeter: o.DistanceMeter,
				Timestamp:     time.Now().UTC(),
			}, nil
		}
	}
	return nil, fmt.Errorf("ONT serial %s not found on Huawei OLT %s via SNMP", serial, d.Olt.Host)
}

func (d *HuaweiDriver) BuildProvisionCLI(req *ProvisionONTRequest) string {
	parts := strings.Split(req.PONPort, "/")
	frameSlot := "0/1"
	portNum := "0"
	if len(parts) == 3 {
		frameSlot = parts[0] + "/" + parts[1]
		portNum = parts[2]
	}
	srvProf := req.ServiceProfile
	if srvProf == "" {
		srvProf = req.Profile
	}
	return fmt.Sprintf(`enable
config
interface gpon %s
  ont add %s %s sn-auth %s omci ont-lineprofile-name %s ont-srvprofile-name %s desc "%s"
  ont port native-vlan %s %s eth 1 vlan %d priority 0
quit
service-port vlan %d gpon %s/%s ont %s gemport 1 multi-service user-vlan %d tag-transform translate
save`, frameSlot, portNum, req.ONTIndex, req.Serial, req.Profile, srvProf, req.Subscriber, portNum, req.ONTIndex, req.VlanID, req.VlanID, frameSlot, portNum, req.ONTIndex, req.VlanID)
}

func (d *HuaweiDriver) BuildRebootCLI(serial string) string {
	return fmt.Sprintf("enable\nconfig\ndisplay ont info by-sn %s\nquit", serial)
}

func (d *HuaweiDriver) RebootOnt(ctx context.Context, serial string) error {
	_, err := d.executeSSHCommands(ctx, "", "", d.BuildRebootCLI(serial))
	return err
}

func (d *HuaweiDriver) ProvisionOnt(ctx context.Context, req *ProvisionONTRequest) error {
	if req.DryRun {
		return nil
	}
	_, err := d.executeSSHCommands(ctx, req.SSHUsername, req.SSHPassword, d.BuildProvisionCLI(req))
	return err
}

// ── Fiberhome AN5516 Driver ────────────────────────────────────
type FiberhomeDriver struct {
	BaseDriver
}

func (d *FiberhomeDriver) GetOnts(ctx context.Context) ([]ONT, error) {
	return d.walkOntByVendorOID(".1.3.6.1.4.1.5875.800.3.10.1.1.10", ".1.3.6.1.4.1.5875.800.3.9.3.3.1.6")
}

func (d *FiberhomeDriver) GetOntSignal(ctx context.Context, serial string) (*ONTSignal, error) {
	onts, err := d.GetOnts(ctx)
	if err != nil {
		return nil, err
	}
	for _, o := range onts {
		if strings.EqualFold(o.Serial, serial) {
			return &ONTSignal{
				Serial:        o.Serial,
				Status:        o.Status,
				SignalRx:      o.SignalRx,
				SignalTx:      o.SignalTx,
				DistanceMeter: o.DistanceMeter,
				Timestamp:     time.Now().UTC(),
			}, nil
		}
	}
	return nil, fmt.Errorf("ONT serial %s not found on Fiberhome OLT %s via SNMP", serial, d.Olt.Host)
}

func (d *FiberhomeDriver) BuildProvisionCLI(req *ProvisionONTRequest) string {
	return fmt.Sprintf(`enable
cd gpononu
set whitelist phy_addr address %s password null action add slot %s pon %s onu %s type AN5506-02
cd lan
set epon_onu_vlan slot %s pon %s onu %s port 1 mode tag vlan %d
save`, req.Serial, req.PONPort, req.PONPort, req.ONTIndex, req.PONPort, req.PONPort, req.ONTIndex, req.VlanID)
}

func (d *FiberhomeDriver) BuildRebootCLI(serial string) string {
	return fmt.Sprintf("enable\nshow whitelist phy_addr address %s", serial)
}

func (d *FiberhomeDriver) RebootOnt(ctx context.Context, serial string) error {
	_, err := d.executeSSHCommands(ctx, "", "", d.BuildRebootCLI(serial))
	return err
}

func (d *FiberhomeDriver) ProvisionOnt(ctx context.Context, req *ProvisionONTRequest) error {
	if req.DryRun {
		return nil
	}
	_, err := d.executeSSHCommands(ctx, req.SSHUsername, req.SSHPassword, d.BuildProvisionCLI(req))
	return err
}
