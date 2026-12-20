use poseidon::poseidon::bn254::{hash_3, hash_4};

// 2^20 = 1,048,576 accounts. Must match TREE_DEPTH in scripts/src/merkleTree.ts.
global DEPTH: u32 = 20;

/// Proves: "`leaf` commits to some (user_id, salt, balance) and is included in the
/// Merkle sum tree whose root is (root_hash, root_sum)".
///
/// The user recomputes `leaf` from their own data, so a valid proof means that
/// their exact balance is counted in root_sum.
fn main(
    user_id: Field,
    salt: Field,
    balance: u128,
    path_hashes: [Field; DEPTH],
    path_sums: [u128; DEPTH],
    path_indices: [bool; DEPTH],
    leaf: pub Field,
    root_hash: pub Field,
    root_sum: pub u128
) {
    assert(hash_3([user_id, salt, balance as Field]) == leaf, "Leaf does not match");

    let mut current_hash = leaf;
    let mut current_sum: u128 = balance;

    for i in 0..DEPTH {
        let (left_hash, left_sum, right_hash, right_sum) = if path_indices[i] {
            (path_hashes[i], path_sums[i], current_hash, current_sum)
        } else {
            (current_hash, current_sum, path_hashes[i], path_sums[i])
        };
        current_hash = hash_4([left_hash, left_sum as Field, right_hash, right_sum as Field]);
        current_sum = left_sum + right_sum;
    }

    assert(current_hash == root_hash, "Root hash does not match");
    assert(current_sum == root_sum, "Root sum does not match");
}

// ========================= TESTS =========================

/// Root of a tree where every sibling is (hash = level + 1, sum = 10) and the user
/// alternates between left and right child.
fn fixture(
    leaf: Field,
    balance: u128,
) -> ([Field; DEPTH], [u128; DEPTH], [bool; DEPTH], Field, u128) {
    let mut hashes = [0; DEPTH];
    let sums: [u128; DEPTH] = [10; DEPTH];
    let mut dirs = [false; DEPTH];
    let mut h = leaf;
    let mut s = balance;
    for i in 0..DEPTH {
        hashes[i] = (i + 1) as Field;
        dirs[i] = i % 2 == 1;
        h = if dirs[i] {
            hash_4([hashes[i], 10, h, s as Field])
        } else {
            hash_4([h, s as Field, hashes[i], 10])
        };
        s = s + 10;
    }
    (hashes, sums, dirs, h, s)
}

#[test]
fn test_valid_path() {
    let leaf = hash_3([7, 8, 100]);
    let (h, s, d, root, total) = fixture(leaf, 100);
    main(7, 8, 100, h, s, d, leaf, root, total);
}

#[test]
fn test_leaf_hash_matches_ts() {
    // Same vector as scripts/test/tree.test.ts
    assert(hash_3([1, 2, 100]) == 21362129056158329025019672339647649050330365837101218665366675844875421984058);
}

#[test(should_fail_with = "Leaf does not match")]
fn test_wrong_balance_fails() {
    let leaf = hash_3([7, 8, 100]);
    let (h, s, d, root, total) = fixture(leaf, 100);
    main(7, 8, 99, h, s, d, leaf, root, total);
}

#[test(should_fail_with = "Leaf does not match")]
fn test_other_users_id_fails() {
    let leaf = hash_3([7, 8, 100]);
    let (h, s, d, root, total) = fixture(leaf, 100);
    main(9, 8, 100, h, s, d, leaf, root, total);
}

#[test(should_fail_with = "Root hash does not match")]
fn test_tampered_sibling_sum_fails() {
    let leaf = hash_3([7, 8, 100]);
    let (h, mut s, d, root, total) = fixture(leaf, 100);
    s[3] = 0;
    main(7, 8, 100, h, s, d, leaf, root, total - 10);
}

#[test(should_fail_with = "Root sum does not match")]
fn test_understated_total_fails() {
    let leaf = hash_3([7, 8, 100]);
    let (h, s, d, root, total) = fixture(leaf, 100);
    main(7, 8, 100, h, s, d, leaf, root, total - 1);
}

#[test(should_fail_with = "attempt to add with overflow")]
fn test_sum_overflow_fails() {
    let leaf = hash_3([7, 8, 100]);
    let (h, mut s, d, root, total) = fixture(leaf, 100);
    s[0] = 0xffffffffffffffffffffffffffffffff;
    main(7, 8, 100, h, s, d, leaf, root, total);
}