import argparse


def main() -> None:
    p = argparse.ArgumentParser(description="R10 RPi + Hanback HAT Energy & Battery Calculator")
    p.add_argument("--active-ma", type=float, default=680.0, help="Fan/alert active current (mA)")
    p.add_argument("--idle-ma", type=float, default=420.0, help="Idle sensing/Wi-Fi current (mA)")
    p.add_argument("--duty", type=float, default=0.25, help="Active fan duty cycle (0.0-1.0)")
    p.add_argument("--voltage", type=float, default=5.0, help="Supply voltage (V)")
    p.add_argument("--battery-mah", type=float, default=10000.0, help="Battery capacity (mAh)")
    a = p.parse_args()

    duty = max(0.0, min(1.0, a.duty))
    avg_ma = a.active_ma * duty + a.idle_ma * (1.0 - duty)
    avg_w = (avg_ma / 1000.0) * a.voltage
    wh_day = avg_w * 24.0
    runtime_h = a.battery_mah / avg_ma if avg_ma > 0 else 0.0

    print(f"Inputs       : active={a.active_ma:.0f} mA, idle={a.idle_ma:.0f} mA, duty={duty:.0%}, V={a.voltage:.1f} V, batt={a.battery_mah:.0f} mAh")
    print(f"Avg Current  : {avg_ma:.1f} mA")
    print(f"Avg Power    : {avg_w:.2f} W")
    print(f"Daily Energy : {wh_day:.2f} Wh/day")
    print(f"Battery Life : {runtime_h:.1f} hours")


if __name__ == "__main__":
    main()
