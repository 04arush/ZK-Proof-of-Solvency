// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { Script, console } from "forge-std/Script.sol";
import { HonkVerifier } from "../src/UltraHonkVerifier.sol";
import { SolvencyRegistry } from "../src/SolvencyRegistry.sol";

contract Deploy is Script {
    function run() external returns (SolvencyRegistry registry) {
        address asset = vm.envAddress("ASSET"); // 0x0 for native ETH
        uint64 maxAge = uint64(vm.envUint("MAX_AGE"));
        address owner = vm.envAddress("OWNER");
        address publisher = vm.envAddress("PUBLISHER");

        vm.startBroadcast();
        registry = new SolvencyRegistry(address(new HonkVerifier()), asset, maxAge, owner, publisher);
        vm.stopBroadcast();
        console.log("REGISTRY=%s", address(registry));
    }
}