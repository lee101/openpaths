package queries

import "testing"

func TestComputeBoundedDeduction(t *testing.T) {
	// First-time / unpaid user: never allowed to go negative, drains to 0 so they can't loop.
	bal, deducted := ComputeBoundedDeduction(500, 2500, false)
	if bal != 0 || deducted != 500 {
		t.Fatalf("unpaid user: got bal=%d deducted=%d, want 0/500", bal, deducted)
	}

	// Unpaid user already at 0: no negative balance allowed.
	bal, deducted = ComputeBoundedDeduction(0, 100, false)
	if bal != 0 || deducted != 0 {
		t.Fatalf("unpaid zero user: got bal=%d deducted=%d, want 0/0", bal, deducted)
	}

	// Paying API user: small overdraft leniency up to -$1.00 (-10000 units).
	bal, deducted = ComputeBoundedDeduction(500, 2500, true)
	if bal != -2000 || deducted != 2500 {
		t.Fatalf("paying user small overdraft: got bal=%d deducted=%d, want -2000/2500", bal, deducted)
	}

	// Paying API user: hard-clamped at -$1.00 (-10000 units), cannot go deeply negative.
	bal, deducted = ComputeBoundedDeduction(500, 50000, true)
	if bal != -PayingUserMaxOverdraftUnits || deducted != 500+PayingUserMaxOverdraftUnits {
		t.Fatalf("paying user clamped overdraft: got bal=%d deducted=%d, want -%d/%d",
			bal, deducted, PayingUserMaxOverdraftUnits, 500+PayingUserMaxOverdraftUnits)
	}

	// Paying user already at overdraft floor: cannot deduct further.
	bal, deducted = ComputeBoundedDeduction(-PayingUserMaxOverdraftUnits, 500, true)
	if bal != -PayingUserMaxOverdraftUnits || deducted != 0 {
		t.Fatalf("paying user at floor: got bal=%d deducted=%d, want -%d/0",
			bal, deducted, PayingUserMaxOverdraftUnits)
	}
}
