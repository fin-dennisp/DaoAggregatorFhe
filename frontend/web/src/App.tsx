import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface ProposalData {
  id: string;
  title: string;
  description: string;
  creator: string;
  timestamp: number;
  chain: string;
  encryptedVoteCount: number;
  publicValue1: number;
  publicValue2: number;
  isVerified: boolean;
  decryptedValue: number;
  encryptedValueHandle?: string;
}

interface UserHistory {
  action: string;
  proposalId: string;
  timestamp: number;
  chain: string;
  status: string;
}

interface Statistics {
  totalProposals: number;
  verifiedProposals: number;
  averageVoteCount: number;
  activeChains: number;
  totalVotes: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [proposals, setProposals] = useState<ProposalData[]>([]);
  const [userHistory, setUserHistory] = useState<UserHistory[]>([]);
  const [statistics, setStatistics] = useState<Statistics>({
    totalProposals: 0,
    verifiedProposals: 0,
    averageVoteCount: 0,
    activeChains: 0,
    totalVotes: 0
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedChain, setSelectedChain] = useState("all");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingProposal, setCreatingProposal] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newProposalData, setNewProposalData] = useState({ 
    title: "", 
    description: "", 
    voteCount: "", 
    chain: "Ethereum" 
  });
  const [selectedProposal, setSelectedProposal] = useState<ProposalData | null>(null);
  const [showChartModal, setShowChartModal] = useState(false);
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [activeTab, setActiveTab] = useState("dashboard");

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevm = async () => {
      if (!isConnected || isInitialized || fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('FHEVM initialization failed:', error);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevm();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        console.warn('No contract available');
        setProposals([]);
        setLoading(false);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const proposalsList: ProposalData[] = [];
      const chains = new Set<string>();
      let totalVotes = 0;
      let verifiedCount = 0;
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          const chain = businessId.includes('eth') ? 'Ethereum' : 
                       businessId.includes('sol') ? 'Solana' : 
                       businessId.includes('arb') ? 'Arbitrum' : 'Unknown';
          chains.add(chain);
          
          proposalsList.push({
            id: businessId,
            title: businessData.name,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            chain: chain,
            encryptedVoteCount: 0,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
          
          if (businessData.isVerified) {
            verifiedCount++;
            totalVotes += Number(businessData.decryptedValue) || 0;
          }
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      
      setProposals(proposalsList);
      setStatistics({
        totalProposals: proposalsList.length,
        verifiedProposals: verifiedCount,
        averageVoteCount: verifiedCount > 0 ? Math.round(totalVotes / verifiedCount) : 0,
        activeChains: chains.size,
        totalVotes: totalVotes
      });
    } catch (e) {
      console.error('Failed to load data:', e);
      setProposals([]);
    } finally { 
      setLoading(false); 
    }
  };

  const filteredProposals = proposals.filter(proposal => {
    const matchesSearch = proposal.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         proposal.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesChain = selectedChain === "all" || proposal.chain === selectedChain;
    return matchesSearch && matchesChain;
  });

  const handleCreateProposal = async () => {
    if (!isConnected || !address) { 
      setShowConnectPrompt(true);
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingProposal(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating proposal with FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      
      const voteValue = parseInt(newProposalData.voteCount) || 0;
      const businessId = `proposal-${Date.now()}-${newProposalData.chain.toLowerCase()}`;
      
      const contractAddress = await contract.getAddress();
      const encryptedResult = await encrypt(contractAddress, address, voteValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newProposalData.title,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        Date.now(),
        0,
        newProposalData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      addUserHistory("Create Proposal", businessId, newProposalData.chain, "success");
      
      setTransactionStatus({ visible: true, status: "success", message: "Proposal created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewProposalData({ title: "", description: "", voteCount: "", chain: "Ethereum" });
    } catch (e: any) {
      addUserHistory("Create Proposal", "Failed", newProposalData.chain, "error");
      const errorMessage = e.message?.includes("user rejected") 
        ? "Transaction rejected" 
        : "Submission failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingProposal(false); 
    }
  };

  const handleDecryptProposal = async (proposalId: string) => {
    if (!isConnected || !address) { 
      setShowConnectPrompt(true);
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setTransactionStatus({ visible: true, status: "pending", message: "Decrypting with FHE..." });
    
    try {
      const contractRead = await getContractReadOnly();
      const contractWrite = await getContractWithSigner();
      if (!contractRead || !contractWrite) return;
      
      const businessData = await contractRead.getBusinessData(proposalId);
      if (businessData.isVerified) {
        setTransactionStatus({ visible: true, status: "success", message: "Already verified" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addUserHistory("Verify Decryption", proposalId, "All", "already-verified");
        return;
      }
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(proposalId);
      const contractAddress = await contractWrite.getAddress();
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(proposalId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying on-chain..." });
      
      addUserHistory("Verify Decryption", proposalId, "All", "success");
      setTransactionStatus({ visible: true, status: "success", message: "Data verified!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      
      await loadData();
    } catch (e: any) { 
      addUserHistory("Verify Decryption", proposalId, "All", "error");
      setTransactionStatus({ visible: true, status: "error", message: "Decryption failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const addUserHistory = (action: string, proposalId: string, chain: string, status: string) => {
    const newHistory: UserHistory = {
      action,
      proposalId,
      timestamp: Date.now(),
      chain,
      status
    };
    setUserHistory(prev => [newHistory, ...prev.slice(0, 9)]);
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract available" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      console.error('Check availability failed:', e);
    }
  };

  const renderStatistics = () => {
    return (
      <div className="statistics-grid">
        <div className="stat-card metal">
          <h3>Total Proposals</h3>
          <div className="stat-value">{statistics.totalProposals}</div>
          <div className="stat-change">Across {statistics.activeChains} chains</div>
        </div>
        <div className="stat-card metal">
          <h3>Verified Votes</h3>
          <div className="stat-value">{statistics.verifiedProposals}</div>
          <div className="stat-change">FHE Protected</div>
        </div>
        <div className="stat-card metal">
          <h3>Avg Votes</h3>
          <div className="stat-value">{statistics.averageVoteCount}</div>
          <div className="stat-change">Per proposal</div>
        </div>
        <div className="stat-card metal">
          <h3>Total Votes</h3>
          <div className="stat-value">{statistics.totalVotes}</div>
          <div className="stat-change">Encrypted count</div>
        </div>
      </div>
    );
  };

  const renderChart = () => {
    const chainData = proposals.reduce((acc, proposal) => {
      acc[proposal.chain] = (acc[proposal.chain] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    const max = Math.max(...Object.values(chainData), 1);
    
    return (
      <div className="chart-container">
        <h3>Proposals by Chain</h3>
        <div className="chart-bars">
          {Object.entries(chainData).map(([chain, count]) => (
            <div key={chain} className="chart-bar">
              <div className="bar-label">{chain}</div>
              <div className="bar-track">
                <div 
                  className="bar-fill" 
                  style={{ width: `${(count / max) * 100}%` }}
                >
                  <span className="bar-value">{count}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderFHEProcess = () => {
    return (
      <div className="fhe-process">
        <div className="process-step">
          <div className="step-number">1</div>
          <div className="step-content">
            <h4>Encrypt Vote</h4>
            <p>Vote count encrypted with FHE</p>
          </div>
        </div>
        <div className="process-arrow">→</div>
        <div className="process-step">
          <div className="step-number">2</div>
          <div className="step-content">
            <h4>Store on-chain</h4>
            <p>Encrypted data stored cross-chain</p>
          </div>
        </div>
        <div className="process-arrow">→</div>
        <div className="process-step">
          <div className="step-number">3</div>
          <div className="step-content">
            <h4>Compute</h4>
            <p>FHE homomorphic computation</p>
          </div>
        </div>
        <div className="process-arrow">→</div>
        <div className="process-step">
          <div className="step-number">4</div>
          <div className="step-content">
            <h4>Verify</h4>
            <p>Offline decrypt & verify</p>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted governance...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>FHE DAO Aggregator</h1>
          <p>Confidential Cross-chain Governance</p>
        </div>
        
        <div className="header-controls">
          <button className="header-btn" onClick={handleCheckAvailability}>
            Check Status
          </button>
          <div className="wallet-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      <nav className="app-nav">
        <button 
          className={`nav-btn ${activeTab === "dashboard" ? "active" : ""}`}
          onClick={() => setActiveTab("dashboard")}
        >
          Dashboard
        </button>
        <button 
          className={`nav-btn ${activeTab === "proposals" ? "active" : ""}`}
          onClick={() => setActiveTab("proposals")}
        >
          Proposals
        </button>
        <button 
          className={`nav-btn ${activeTab === "history" ? "active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          History
        </button>
        <button 
          className={`nav-btn ${activeTab === "charts" ? "active" : ""}`}
          onClick={() => setShowChartModal(true)}
        >
          Analytics
        </button>
      </nav>

      <div className="dashboard-container">
        {activeTab === "dashboard" && (
          <>
            <div className="dashboard-column">
              {renderStatistics()}
              
              <div className="panel metal-panel">
                <h3>FHE Process Flow</h3>
                {renderFHEProcess()}
              </div>
            </div>
            
            <div className="dashboard-column">
              <div className="panel metal-panel">
                <h3>Real-time Activity</h3>
                <div className="activity-feed">
                  {userHistory.slice(0, 5).map((history, index) => (
                    <div key={index} className="activity-item">
                      <div className="activity-icon">•</div>
                      <div className="activity-content">
                        <span className="activity-action">{history.action}</span>
                        <span className="activity-chain">{history.chain}</span>
                        <span className={`activity-status ${history.status}`}>{history.status}</span>
                      </div>
                      <div className="activity-time">
                        {new Date(history.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  ))}
                  {userHistory.length === 0 && (
                    <div className="no-activity">No activity yet</div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {activeTab === "proposals" && (
          <div className="proposals-container">
            <div className="search-bar">
              <input
                type="text"
                placeholder="Search proposals..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="search-input"
              />
              <select 
                value={selectedChain} 
                onChange={(e) => setSelectedChain(e.target.value)}
                className="chain-select"
              >
                <option value="all">All Chains</option>
                <option value="Ethereum">Ethereum</option>
                <option value="Solana">Solana</option>
                <option value="Arbitrum">Arbitrum</option>
              </select>
              <button 
                className="create-btn"
                onClick={() => setShowCreateModal(true)}
                disabled={!isConnected || !isInitialized}
              >
                + New Proposal
              </button>
            </div>
            
            <div className="proposals-grid">
              {filteredProposals.map((proposal) => (
                <div 
                  key={proposal.id} 
                  className={`proposal-card ${proposal.isVerified ? "verified" : ""}`}
                  onClick={() => setSelectedProposal(proposal)}
                >
                  <div className="proposal-header">
                    <h4>{proposal.title}</h4>
                    <span className="chain-badge">{proposal.chain}</span>
                  </div>
                  <p className="proposal-desc">{proposal.description}</p>
                  <div className="proposal-meta">
                    <span>Creator: {proposal.creator.substring(0, 6)}...{proposal.creator.substring(38)}</span>
                    <span>{new Date(proposal.timestamp * 1000).toLocaleDateString()}</span>
                  </div>
                  <div className="proposal-status">
                    {proposal.isVerified ? (
                      <span className="status-verified">✅ {proposal.decryptedValue} votes</span>
                    ) : (
                      <span className="status-encrypted">🔐 Encrypted</span>
                    )}
                  </div>
                </div>
              ))}
              {filteredProposals.length === 0 && (
                <div className="no-proposals">
                  <p>No proposals found</p>
                  <button 
                    className="create-btn"
                    onClick={() => setShowCreateModal(true)}
                  >
                    Create First Proposal
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "history" && (
          <div className="history-container">
            <div className="panel metal-panel">
              <h3>User Operation History</h3>
              <div className="history-table">
                <div className="table-header">
                  <div className="table-cell">Action</div>
                  <div className="table-cell">Proposal ID</div>
                  <div className="table-cell">Chain</div>
                  <div className="table-cell">Status</div>
                  <div className="table-cell">Time</div>
                </div>
                {userHistory.map((history, index) => (
                  <div key={index} className="table-row">
                    <div className="table-cell">{history.action}</div>
                    <div className="table-cell">{history.proposalId.substring(0, 20)}...</div>
                    <div className="table-cell">{history.chain}</div>
                    <div className={`table-cell status-${history.status}`}>{history.status}</div>
                    <div className="table-cell">
                      {new Date(history.timestamp).toLocaleString()}
                    </div>
                  </div>
                ))}
                {userHistory.length === 0 && (
                  <div className="no-history">No history available</div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>New Governance Proposal</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-btn">&times;</button>
            </div>
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption</strong>
                <p>Vote count will be encrypted with FHE (Integer only)</p>
              </div>
              
              <div className="form-group">
                <label>Proposal Title *</label>
                <input 
                  type="text" 
                  value={newProposalData.title} 
                  onChange={(e) => setNewProposalData({...newProposalData, title: e.target.value})} 
                  placeholder="Enter proposal title..." 
                />
              </div>
              
              <div className="form-group">
                <label>Description *</label>
                <textarea 
                  value={newProposalData.description} 
                  onChange={(e) => setNewProposalData({...newProposalData, description: e.target.value})} 
                  placeholder="Describe the proposal..." 
                />
              </div>
              
              <div className="form-row">
                <div className="form-group">
                  <label>Initial Vote Count (Integer) *</label>
                  <input 
                    type="number" 
                    value={newProposalData.voteCount} 
                    onChange={(e) => setNewProposalData({...newProposalData, voteCount: e.target.value})} 
                    placeholder="Enter vote count..." 
                    min="0"
                    step="1"
                  />
                  <div className="data-label">FHE Encrypted</div>
                </div>
                
                <div className="form-group">
                  <label>Chain *</label>
                  <select 
                    value={newProposalData.chain} 
                    onChange={(e) => setNewProposalData({...newProposalData, chain: e.target.value})}
                  >
                    <option value="Ethereum">Ethereum</option>
                    <option value="Solana">Solana</option>
                    <option value="Arbitrum">Arbitrum</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={handleCreateProposal} 
                disabled={creatingProposal || isEncrypting || !newProposalData.title || !newProposalData.voteCount || !newProposalData.description}
                className="submit-btn"
              >
                {creatingProposal || isEncrypting ? "Encrypting..." : "Create Proposal"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedProposal && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Proposal Details</h2>
              <button onClick={() => setSelectedProposal(null)} className="close-btn">&times;</button>
            </div>
            <div className="modal-body">
              <div className="detail-section">
                <h3>{selectedProposal.title}</h3>
                <p className="proposal-description">{selectedProposal.description}</p>
                
                <div className="detail-grid">
                  <div className="detail-item">
                    <span>Creator:</span>
                    <strong>{selectedProposal.creator}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Chain:</span>
                    <strong>{selectedProposal.chain}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Created:</span>
                    <strong>{new Date(selectedProposal.timestamp * 1000).toLocaleString()}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Status:</span>
                    <strong className={selectedProposal.isVerified ? "verified" : "encrypted"}>
                      {selectedProposal.isVerified ? "Verified" : "Encrypted"}
                    </strong>
                  </div>
                </div>
                
                <div className="vote-section">
                  <h4>Vote Data</h4>
                  <div className="vote-display">
                    {selectedProposal.isVerified ? (
                      <div className="vote-verified">
                        <span className="vote-label">Decrypted Votes:</span>
                        <span className="vote-value">{selectedProposal.decryptedValue}</span>
                        <span className="verified-badge">✅ On-chain Verified</span>
                      </div>
                    ) : (
                      <div className="vote-encrypted">
                        <span className="vote-label">Vote Count:</span>
                        <span className="vote-value">🔐 Encrypted</span>
                        <button 
                          className="decrypt-btn"
                          onClick={() => handleDecryptProposal(selectedProposal.id)}
                          disabled={!isConnected || !isInitialized}
                        >
                          {!isConnected ? "Connect to Decrypt" : "Verify Decryption"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setSelectedProposal(null)} className="close-btn">Close</button>
              {!selectedProposal.isVerified && isConnected && isInitialized && (
                <button 
                  onClick={() => handleDecryptProposal(selectedProposal.id)}
                  className="decrypt-btn"
                >
                  Verify on-chain
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showChartModal && (
        <div className="modal-overlay">
          <div className="chart-modal">
            <div className="modal-header">
              <h2>Governance Analytics</h2>
              <button onClick={() => setShowChartModal(false)} className="close-btn">&times;</button>
            </div>
            <div className="modal-body">
              {renderChart()}
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;