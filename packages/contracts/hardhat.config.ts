import { HardhatUserConfig, vars } from "hardhat/config";
import "@openzeppelin/hardhat-upgrades";
import "@nomicfoundation/hardhat-toolbox";

// Sepolia (#445). The settings come from Hardhat's configuration variables (`npx hardhat vars set
// NAME`, stored on your computer, outside the repo) or from environment variables of the same name.
// None is needed for the local chain or the tests.
function setting(name: string, fallback = ""): string {
  return process.env[name] ?? (vars.has(name) ? vars.get(name) : fallback);
}

const deployerKey = setting("DEPLOYER_PRIVATE_KEY");

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      evmVersion: "shanghai", 
      optimizer: {
        enabled: true,
        runs: 200
      }
    }
  },
  networks: {
    sepolia: {
      // Pinax's keyless endpoint, as Monark asked (#277)
      url: setting("SEPOLIA_RPC_URL", "https://sepolia.rpc.pinax.network"),
      chainId: 11155111,
      // The deployer becomes the contract's admin. MetaMask exports keys without the 0x.
      accounts: deployerKey ? [deployerKey.startsWith("0x") ? deployerKey : `0x${deployerKey}`] : [],
    },
  },
  // For `npx hardhat verify` (#205): one etherscan.io key works for every Etherscan chain, Sepolia too
  etherscan: {
    apiKey: setting("ETHERSCAN_API_KEY"),
  },
};

export default config;
