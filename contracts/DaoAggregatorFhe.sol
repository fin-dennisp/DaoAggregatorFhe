pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract DaoAggregatorFhe is ZamaEthereumConfig {
    
    struct GovernanceData {
        string daoName;                    
        euint32 encryptedVote;        
        uint256 proposalId;          
        uint256 chainId;          
        string description;            
        address voter;               
        uint256 timestamp;             
        uint32 decryptedVote; 
        bool isVerified; 
    }
    

    mapping(string => GovernanceData) public governanceData;
    
    string[] public governanceIds;
    
    event GovernanceDataCreated(string indexed governanceId, address indexed voter);
    event DecryptionVerified(string indexed governanceId, uint32 decryptedVote);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createGovernanceData(
        string calldata governanceId,
        string calldata daoName,
        externalEuint32 encryptedVote,
        bytes calldata inputProof,
        uint256 proposalId,
        uint256 chainId,
        string calldata description
    ) external {
        require(bytes(governanceData[governanceId].daoName).length == 0, "Governance data already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedVote, inputProof)), "Invalid encrypted input");
        
        governanceData[governanceId] = GovernanceData({
            daoName: daoName,
            encryptedVote: FHE.fromExternal(encryptedVote, inputProof),
            proposalId: proposalId,
            chainId: chainId,
            description: description,
            voter: msg.sender,
            timestamp: block.timestamp,
            decryptedVote: 0,
            isVerified: false
        });
        
        FHE.allowThis(governanceData[governanceId].encryptedVote);
        
        FHE.makePubliclyDecryptable(governanceData[governanceId].encryptedVote);
        
        governanceIds.push(governanceId);
        
        emit GovernanceDataCreated(governanceId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata governanceId, 
        bytes memory abiEncodedClearVote,
        bytes memory decryptionProof
    ) external {
        require(bytes(governanceData[governanceId].daoName).length > 0, "Governance data does not exist");
        require(!governanceData[governanceId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(governanceData[governanceId].encryptedVote);
        
        FHE.checkSignatures(cts, abiEncodedClearVote, decryptionProof);
        
        uint32 decodedVote = abi.decode(abiEncodedClearVote, (uint32));
        
        governanceData[governanceId].decryptedVote = decodedVote;
        governanceData[governanceId].isVerified = true;
        
        emit DecryptionVerified(governanceId, decodedVote);
    }
    
    function getEncryptedVote(string calldata governanceId) external view returns (euint32) {
        require(bytes(governanceData[governanceId].daoName).length > 0, "Governance data does not exist");
        return governanceData[governanceId].encryptedVote;
    }
    
    function getGovernanceData(string calldata governanceId) external view returns (
        string memory daoName,
        uint256 proposalId,
        uint256 chainId,
        string memory description,
        address voter,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedVote
    ) {
        require(bytes(governanceData[governanceId].daoName).length > 0, "Governance data does not exist");
        GovernanceData storage data = governanceData[governanceId];
        
        return (
            data.daoName,
            data.proposalId,
            data.chainId,
            data.description,
            data.voter,
            data.timestamp,
            data.isVerified,
            data.decryptedVote
        );
    }
    
    function getAllGovernanceIds() external view returns (string[] memory) {
        return governanceIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}