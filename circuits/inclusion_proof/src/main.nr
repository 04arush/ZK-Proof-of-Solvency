use poseidon::poseidon::bn254::{hash_2, hash_4};

global DEPTH: u32 = 2;

fn main(
    balance: u64,
    secret: Field,
    path_hashes: [Field; DEPTH],
    // Sibling subtree sums are range-checked to [0, 2^64) by their type. Without this,
    // an operator could pass a "negative" sum (p - x) and hide liabilities.
    path_sums: [u64; DEPTH],
    path_indices: [bool; DEPTH],
    root_hash: pub Field,
    root_sum: pub u64,
) {
    // Constraint 1: recompute the leaf
    let leaf_hash = hash_2([secret, balance as Field]);

    // Constraint 2: walk up the Merkle tree.
    // current_sum is a u64, so every addition is overflow-checked: no node sum can wrap.
    let mut current_hash = leaf_hash;
    let mut current_sum: u64 = balance;

    for i in 0..DEPTH {
        let sibling_hash = path_hashes[i];
        let sibling_sum = path_sums[i];

        let (left_hash, left_sum, right_hash, right_sum) = if path_indices[i] {
            (sibling_hash, sibling_sum, current_hash, current_sum)
        } else {
            (current_hash, current_sum, sibling_hash, sibling_sum)
        };

        current_hash = hash_4([left_hash, left_sum as Field, right_hash, right_sum as Field]);
        current_sum = left_sum + right_sum;
    }

    // Constraint 3: computed root must match the public input
    assert(current_hash == root_hash, "Root hash does not match");
    assert(current_sum == root_sum, "Root sum does not match");
}

#[test]
fn test_leaf_hash_matches_ts() {
    let expected: Field = 9326983004124375216551096032771341412132084386804905225430866942582012914771;
    let computed = hash_2([1, 100]);
    assert(computed == expected, "Poseidon output does not match TypeScript hash. Bug: Hash mismatch");
}

#[test(should_fail_with = "Root hash does not match")]
fn test_tampered_balance_fails() {
    main(
        999,
        111,
        [7084943248676488125621343905198874488660816445407727855697413019739432601422, 20005602404344041849787639084770724552013063169321901524192746524806189726681],
        [50, 150],
        [false, false],
        18257237824409374571232224204969554156633458997522455585510909277740193481569,
        300
    );
}

#[test(should_fail_with = "Root sum does not match")]
fn test_wrong_root_sum_fails() {
    main(
        100,
        111,
        [7084943248676488125621343905198874488660816445407727855697413019739432601422, 20005602404344041849787639084770724552013063169321901524192746524806189726681],
        [50, 150],
        [false, false],
        18257237824409374571232224204969554156633458997522455585510909277740193481569,
        999
    );
}
// Regression: negative-balance attack. Before sums were range-checked this proof was accepted
// and the operator could declare liabilities of 130 instead of 230. A raw witness of p - 20 for
// a u64 input is now rejected by the integer range constraint. Inside a Noir test the value can
// only be truncated, which then breaks the hash chain, so no valid path for the attack exists.
#[test(should_fail_with = "Root hash does not match")]
fn test_negative_sibling_sum_rejected() {
    // Real users: 100, 50, 80 (liabilities = 230). Operator injects fake leaf with -100.
    let neg_100: Field = -100;
    let a = hash_2([111, 100]);
    let b = hash_2([222, 50]);
    let c = hash_2([333, 80]);
    let d = hash_2([444, neg_100]);
    let ab = hash_4([a, 100, b, 50]);
    let cd = hash_4([c, 80, d, neg_100]);
    let cd_sum: Field = 80 + neg_100;
    let root = hash_4([ab, 150, cd, cd_sum]);
    main(100, 111, [b, cd], [50, cd_sum as u64], [false, false], root, 130);
}

#[test]
fn test_valid_proof_right_child() {
    // User B (index 1) from the demo tree: proves the path_indices = true branch.
    let a = hash_2([111, 100]);
    let cd = hash_4([hash_2([333, 80]), 80, hash_2([444, 70]), 70]);
    let ab = hash_4([a, 100, hash_2([222, 50]), 50]);
    let root = hash_4([ab, 150, cd, 150]);
    main(50, 222, [a, cd], [100, 150], [true, false], root, 300);
}

#[test(should_fail_with = "attempt to add with overflow")]
fn test_sum_overflow_rejected() {
    // Sums wrapping past 2^64 must be rejected, not reduced.
    let max: u64 = 0xffffffffffffffff;
    let b = hash_2([222, max as Field]);
    main(1, 111, [b, 0], [max, 0], [false, false], 0, 0);
}
