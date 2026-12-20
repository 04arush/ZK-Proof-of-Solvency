// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { Test } from "forge-std/Test.sol";
import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { IERC1271 } from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import { HonkVerifier } from "../src/UltraHonkVerifier.sol";
import { SolvencyRegistry } from "../src/SolvencyRegistry.sol";

contract Token is ERC20("T", "T") {
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract SmartWallet is IERC1271 {
    function isValidSignature(bytes32, bytes calldata sig) external pure returns (bytes4) {
        return sig.length == 1 ? IERC1271.isValidSignature.selector : bytes4(0);
    }
}

contract SolvencyRegistryTest is Test {
    uint64 constant MAX_AGE = 1 days;
    address owner = makeAddr("owner");
    address publisher = makeAddr("publisher");

    HonkVerifier verifier;
    SolvencyRegistry reg;
    address wallet;
    uint256 walletKey;
    bytes32 root;
    bytes32 leaf;
    uint128 total;
    bytes proof;

    function setUp() public {
        vm.warp(1_800_000_000);
        string memory json = vm.readFile("test/fixtures/inclusion.json");
        root = vm.parseJsonBytes32(json, ".root");
        leaf = vm.parseJsonBytes32(json, ".leaf");
        total = uint128(vm.parseJsonUint(json, ".total"));
        proof = vm.parseJsonBytes(json, ".proof");
        (wallet, walletKey) = makeAddrAndKey("reserve");
        verifier = new HonkVerifier();
        reg = _deploy(address(0));
    }

    function _deploy(address asset) internal returns (SolvencyRegistry) {
        return new SolvencyRegistry(address(verifier), asset, MAX_AGE, owner, publisher);
    }

    function _sign(SolvencyRegistry r, uint256 key, uint256 deadline) internal view returns (bytes memory) {
        bytes32 domain = keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("SolvencyRegistry"), keccak256("1"), block.chainid, address(r)
        ));
        bytes32 message = keccak256(abi.encode(r.WALLET_TYPEHASH(), wallet, r.asset(), deadline));
        (uint8 v, bytes32 rr, bytes32 s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", domain, message)));
        return abi.encodePacked(rr, s, v);
    }

    function _register(SolvencyRegistry r) internal {
        bytes memory sig = _sign(r, walletKey, block.timestamp);
        vm.prank(owner);
        r.registerWallet(wallet, block.timestamp, sig);
    }

    function _publish() internal {
        _register(reg);
        vm.deal(wallet, total);
        vm.prank(publisher);
        reg.publish(root, total, uint64(block.timestamp));
    }

    // ========================= solvency =========================

    function test_solventUntilReservesLeave() public {
        assertFalse(reg.isSolvent());
        _publish();
        assertEq(reg.epochCount(), 1);
        assertTrue(reg.isSolvent());
        vm.deal(wallet, total - 1);
        assertFalse(reg.isSolvent());
    }

    function test_solvencyExpires() public {
        _publish();
        uint256 t = block.timestamp;
        vm.warp(t + MAX_AGE);
        assertTrue(reg.isSolvent());
        vm.warp(t + MAX_AGE + 1);
        assertFalse(reg.isSolvent());
    }

    function testFuzz_publishRequiresReserves(uint128 held, uint128 owed) public {
        _register(reg);
        vm.deal(wallet, held);
        if (held < owed) vm.expectRevert(abi.encodeWithSelector(SolvencyRegistry.Insolvent.selector, held, owed));
        vm.prank(publisher);
        reg.publish(root, owed, uint64(block.timestamp));
    }

    function test_erc20Reserves() public {
        Token token = new Token();
        SolvencyRegistry r = _deploy(address(token));
        _register(r);
        vm.deal(wallet, 5 ether); // ETH must not count towards a token registry
        token.mint(wallet, 7);
        assertEq(r.reserves(), 7);
    }

    function test_publishRejectsBadCalls() public {
        _publish();
        uint64 t = uint64(block.timestamp);
        vm.expectRevert(SolvencyRegistry.NotPublisher.selector);
        reg.publish(root, 0, t);

        vm.startPrank(publisher);
        vm.expectRevert(SolvencyRegistry.InvalidRoot.selector);
        reg.publish(bytes32(0), 0, t);
        vm.expectRevert(SolvencyRegistry.InvalidSnapshot.selector); // not newer
        reg.publish(root, 0, t);
        vm.expectRevert(SolvencyRegistry.InvalidSnapshot.selector); // in the future
        reg.publish(root, 0, t + 1);
        vm.warp(uint256(t) + MAX_AGE + 2);
        vm.expectRevert(SolvencyRegistry.InvalidSnapshot.selector); // already stale
        reg.publish(root, 0, t + 1);
        vm.stopPrank();
    }

    // ========================= wallets =========================

    function test_registerWalletRejectsBadSignatures() public {
        (, uint256 otherKey) = makeAddrAndKey("other");
        uint256 deadline = block.timestamp;
        bytes memory wrongSigner = _sign(reg, otherKey, deadline);
        bytes memory wrongRegistry = _sign(_deploy(address(0)), walletKey, deadline);
        bytes memory good = _sign(reg, walletKey, deadline);

        vm.startPrank(owner);
        vm.expectRevert(SolvencyRegistry.InvalidSignature.selector);
        reg.registerWallet(wallet, deadline, wrongSigner);
        vm.expectRevert(SolvencyRegistry.InvalidSignature.selector);
        reg.registerWallet(wallet, deadline, wrongRegistry);
        vm.expectRevert(SolvencyRegistry.SignatureExpired.selector);
        reg.registerWallet(wallet, deadline - 1, good);
        reg.registerWallet(wallet, deadline, good);
        vm.expectRevert(SolvencyRegistry.WalletAlreadyAdded.selector); // no double counting
        reg.registerWallet(wallet, deadline, good);
        vm.stopPrank();
    }

    function test_smartWalletsLimitAndRemoval() public {
        uint256 max = reg.MAX_WALLETS();
        address[] memory w = new address[](max + 1);
        vm.startPrank(owner);
        for (uint256 i = 0; i < max; i++) {
            w[i] = address(new SmartWallet());
            vm.deal(w[i], 1);
            reg.registerWallet(w[i], block.timestamp, hex"01");
        }
        w[max] = address(new SmartWallet());
        vm.expectRevert(SolvencyRegistry.TooManyWallets.selector);
        reg.registerWallet(w[max], block.timestamp, hex"01");

        reg.removeWallet(w[0]);
        reg.removeWallet(w[max - 1]);
        vm.expectRevert(SolvencyRegistry.UnknownWallet.selector);
        reg.removeWallet(w[0]);
        vm.expectRevert(SolvencyRegistry.InvalidSignature.selector);
        reg.registerWallet(w[max], block.timestamp, hex"0102");
        vm.stopPrank();
        assertEq(reg.wallets().length, max - 2);
        assertEq(reg.reserves(), max - 2);
    }

    // ========================= inclusion =========================

    function test_verifyInclusion() public {
        _publish();
        assertTrue(reg.verifyInclusion(0, leaf, proof));
        assertFalse(reg.verifyInclusion(0, bytes32(uint256(leaf) ^ 1), proof));
        assertFalse(reg.verifyInclusion(0, leaf, hex"00"));
    }

    function test_inclusionFailsWhenCommittedTotalIsUnderstated() public {
        _register(reg);
        vm.deal(wallet, total);
        vm.prank(publisher);
        reg.publish(root, total - 1, uint64(block.timestamp));
        assertFalse(reg.verifyInclusion(0, leaf, proof));
    }

    // ========================= admin =========================

    function test_adminFunctionsAreRestricted() public {
        bytes memory denied = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this));
        vm.expectRevert(denied);
        reg.setPublisher(address(this));
        vm.expectRevert(denied);
        reg.registerWallet(wallet, block.timestamp, "");
        vm.expectRevert(denied);
        reg.removeWallet(wallet);

        vm.prank(owner);
        reg.setPublisher(address(this));
        assertEq(reg.publisher(), address(this));
    }

    function test_constructorRejectsAddressesWithoutCode() public {
        vm.expectRevert(SolvencyRegistry.InvalidVerifier.selector);
        new SolvencyRegistry(address(0xdead), address(0), MAX_AGE, owner, publisher);
        vm.expectRevert(SolvencyRegistry.InvalidAsset.selector);
        _deploy(address(0xdead));
    }
}