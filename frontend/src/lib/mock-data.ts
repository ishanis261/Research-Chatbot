import { Paper, ProjectWorkspace, ChatMessage, UploadedDoc, UserProfile } from './types';

export const CURRENT_USER: UserProfile = {
  id: 'usr_academic_01',
  full_name: 'Dr. Ishan Sharma',
  email: 'researcher@university.edu',
  institution: 'Center for Multidisciplinary Research & AI',
  primary_domain: 'computer_science_ai',
  role: 'Senior Principal Investigator',
};

export const MOCK_PAPERS: Paper[] = [
  {
    id: 'paper-cs-01',
    title: 'Attention Is All You Need',
    authors: [
      { name: 'Ashish Vaswani', affiliation: 'Google Brain' },
      { name: 'Noam Shazeer', affiliation: 'Google Brain' },
      { name: 'Niki Parmar', affiliation: 'Google Research' },
      { name: 'Jakob Uszkoreit', affiliation: 'Google Research' },
      { name: 'Llion Jones', affiliation: 'Google Research' },
      { name: 'Aidan N. Gomez', affiliation: 'University of Toronto' },
      { name: 'Lukasz Kaiser', affiliation: 'Google Brain' },
      { name: 'Illia Polosukhin' }
    ],
    publication_year: 2017,
    journal_or_conference: 'Advances in Neural Information Processing Systems (NeurIPS 30)',
    doi: '10.48550/arXiv.1706.03762',
    arxiv_id: '1706.03762',
    abstract: 'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. The best performing models also connect the encoder and decoder through an attention mechanism. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
    citation_count: 124500,
    is_open_access: true,
    open_access_pdf: 'https://arxiv.org/pdf/1706.03762.pdf',
    domain: 'computer_science_ai',
    tags: ['Transformers', 'Deep Learning', 'Attention Mechanism', 'NLP'],
    is_saved: true,
    reading_status: 'completed',
    created_at: '2026-10-12T10:00:00Z'
  },
  {
    id: 'paper-med-01',
    title: 'Efficacy and Safety of the mRNA-1273 SARS-CoV-2 Vaccine',
    authors: [
      { name: 'Lindsey R. Baden', affiliation: 'Brigham and Women’s Hospital' },
      { name: 'Hana M. El Sahly', affiliation: 'Baylor College of Medicine' },
      { name: 'Brandon Essink', affiliation: 'Meridian Clinical Research' },
      { name: 'Karen Kotloff', affiliation: 'University of Maryland' }
    ],
    publication_year: 2021,
    journal_or_conference: 'New England Journal of Medicine (NEJM)',
    doi: '10.1056/NEJMoa2035389',
    pubmed_id: '33378609',
    abstract: 'In this phase 3 randomized, observer-blind, placebo-controlled trial conducted at 99 centers across the United States, we evaluated the mRNA-1273 vaccine in preventing coronavirus disease 2019 (Covid-19) illness. The trial enrolled 30,420 volunteers randomly assigned to receive either vaccine or placebo. The mRNA-1273 vaccine showed 94.1% efficacy at preventing Covid-19 illness.',
    citation_count: 9820,
    is_open_access: true,
    domain: 'medical_healthcare',
    tags: ['mRNA Vaccine', 'Clinical Trial Phase 3', 'Immunology', 'Epidemiology'],
    is_saved: true,
    reading_status: 'completed',
    created_at: '2026-10-18T14:30:00Z'
  },
  {
    id: 'paper-bio-01',
    title: 'A Programmable Dual-RNA-Guided DNA Endonuclease in Adaptive Bacterial Immunity',
    authors: [
      { name: 'Martin Jinek', affiliation: 'University of California, Berkeley' },
      { name: 'Krzysztof Chylinski', affiliation: 'University of Vienna' },
      { name: 'Ines Fonfara', affiliation: 'Umeå University' },
      { name: 'Emmanuelle Charpentier', affiliation: 'Max Planck Institute' },
      { name: 'Jennifer A. Doudna', affiliation: 'HHMI / UC Berkeley' }
    ],
    publication_year: 2012,
    journal_or_conference: 'Science',
    doi: '10.1126/science.1225829',
    pubmed_id: '22745249',
    abstract: 'Bacteria and archaea have evolved RNA-mediated adaptive defense systems called clustered regularly interspaced short palindromic repeats (CRISPR)/CRISPR-associated (Cas) that use Cas endonucleases to cleave foreign DNA. Here, we show that the Cas9 endonuclease is guided by a dual-RNA structure to introduce site-specific double-stranded breaks in target DNA.',
    citation_count: 18400,
    is_open_access: true,
    domain: 'biotechnology',
    tags: ['CRISPR-Cas9', 'Genome Editing', 'Molecular Genetics', 'RNA Engineering'],
    is_saved: true,
    reading_status: 'reading',
    created_at: '2026-11-01T09:15:00Z'
  },
  {
    id: 'paper-eng-01',
    title: 'A Fast and Elitist Multiobjective Genetic Algorithm: NSGA-II',
    authors: [
      { name: 'Kalyanmoy Deb', affiliation: 'Indian Institute of Technology Kanpur' },
      { name: 'Amrit Pratap', affiliation: 'IIT Kanpur' },
      { name: 'Sameer Agarwal', affiliation: 'IIT Kanpur' },
      { name: 'T. Meyarivan', affiliation: 'IIT Kanpur' }
    ],
    publication_year: 2002,
    journal_or_conference: 'IEEE Transactions on Evolutionary Computation',
    doi: '10.1109/4235.996017',
    abstract: 'Multi-objective evolutionary algorithms that use non-dominated sorting and sharing have been criticized for their O(MN^3) computational complexity, non-elitism approach, and the need for specifying a sharing parameter. We propose NSGA-II, an algorithm that addresses all three difficulties with an O(MN^2) sorting mechanism and crowded-comparison operator.',
    citation_count: 53100,
    is_open_access: false,
    domain: 'engineering',
    tags: ['Optimization', 'Genetic Algorithms', 'Pareto Frontier', 'Systems Engineering'],
    is_saved: false,
    reading_status: 'to_read',
    created_at: '2026-11-05T11:20:00Z'
  },
  {
    id: 'paper-agri-01',
    title: 'Global Food Demand and the Sustainable Intensification of Agriculture',
    authors: [
      { name: 'David Tilman', affiliation: 'University of Minnesota' },
      { name: 'Christian Balzer', affiliation: 'University of Minnesota' },
      { name: 'Jason Hill', affiliation: 'University of Minnesota' },
      { name: 'B. L. Befort', affiliation: 'University of Minnesota' }
    ],
    publication_year: 2011,
    journal_or_conference: 'Proceedings of the National Academy of Sciences (PNAS)',
    doi: '10.1073/pnas.1116437108',
    abstract: 'Global food demand is forecasted to increase substantially by 2050 due to population growth and rising incomes. We examine agricultural intensification strategies versus land clearing to meet projected demands while minimizing greenhouse gas emissions and nitrogen leaching into aquatic ecosystems.',
    citation_count: 5400,
    is_open_access: true,
    domain: 'agriculture',
    tags: ['Sustainable Agriculture', 'Food Security', 'Agronomy', 'Ecosystem Modeling'],
    is_saved: true,
    reading_status: 'to_read',
    created_at: '2026-11-10T16:00:00Z'
  },
  {
    id: 'paper-env-01',
    title: 'Planetary Boundaries: Guiding Human Development on a Changing Planet',
    authors: [
      { name: 'Will Steffen', affiliation: 'Stockholm Resilience Centre' },
      { name: 'Katherine Richardson', affiliation: 'University of Copenhagen' },
      { name: 'Johan Rockström', affiliation: 'Stockholm University' }
    ],
    publication_year: 2015,
    journal_or_conference: 'Science',
    doi: '10.1126/science.1259855',
    abstract: 'The planetary boundaries framework defines a safe operating space for humanity based on the biophysical processes that regulate the stability of the Earth system. We provide an updated quantitative evaluation of the nine planetary boundaries, finding that climate change, biosphere integrity, and biogeochemical flows have exceeded safe thresholds.',
    citation_count: 9150,
    is_open_access: true,
    domain: 'science_environment',
    tags: ['Earth Systems', 'Climate Change', 'Planetary Boundaries', 'Ecology'],
    is_saved: false,
    reading_status: 'to_read',
    created_at: '2026-11-12T08:45:00Z'
  },
  {
    id: 'paper-soc-01',
    title: 'Inequality in the Long Run',
    authors: [
      { name: 'Thomas Piketty', affiliation: 'Paris School of Economics' },
      { name: 'Emmanuel Saez', affiliation: 'UC Berkeley' }
    ],
    publication_year: 2014,
    journal_or_conference: 'Science',
    doi: '10.1126/science.1251936',
    abstract: 'This paper reviews historical dynamics of income and wealth distribution across developed economies over the past two centuries. We analyze the balance between the rate of return to capital r and economic growth rate g, synthesizing longitudinal fiscal records across Europe and North America.',
    citation_count: 2850,
    is_open_access: true,
    domain: 'social_sciences_humanities',
    tags: ['Economics', 'Wealth Inequality', 'Fiscal Policy', 'Historical Macroeconomics'],
    is_saved: false,
    reading_status: 'to_read',
    created_at: '2026-11-14T13:10:00Z'
  }
];

export const MOCK_PROJECTS: ProjectWorkspace[] = [
  {
    id: 'ws-01',
    title: 'Large-Scale Neuromorphic Architectures',
    description: 'Investigating energy-efficient transformer acceleration using spike-timing-dependent plasticity.',
    domain: 'computer_science_ai',
    is_private: true,
    paper_count: 14,
    citation_count: 82,
    created_at: '2026-09-15T09:00:00Z',
    updated_at: '2026-11-16T18:30:00Z',
    tags: ['Neuromorphic', 'Transformers', 'Edge AI']
  },
  {
    id: 'ws-02',
    title: 'Targeted Immunotherapies & mRNA Assays',
    description: 'Synthesis of phase-3 mRNA delivery mechanisms and adjuvant efficacy in solid tumor microenvironments.',
    domain: 'medical_healthcare',
    is_private: true,
    paper_count: 22,
    citation_count: 145,
    created_at: '2026-10-01T11:00:00Z',
    updated_at: '2026-11-15T14:20:00Z',
    tags: ['Oncology', 'mRNA', 'Clinical Trials']
  },
  {
    id: 'ws-03',
    title: 'Precision Agri-Genomics for Drought Resilience',
    description: 'CRISPR base editing strategies in C4 cereals to improve water-use efficiency under changing climates.',
    domain: 'agriculture',
    is_private: false,
    paper_count: 9,
    citation_count: 41,
    created_at: '2026-10-20T10:15:00Z',
    updated_at: '2026-11-14T11:05:00Z',
    tags: ['CRISPR', 'Crops', 'Climate Adaptation']
  }
];

export const MOCK_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: 'msg-01',
    sender: 'user',
    content: 'What are the main mechanisms by which self-attention avoids recurrent sequential bottlenecks in deep networks?',
    timestamp: '10:42 AM',
    domain: 'computer_science_ai'
  },
  {
    id: 'msg-02',
    sender: 'assistant',
    content: 'In recurrent architectures (RNNs, LSTMs), computation progresses sequentially along symbol positions $t$, creating an inherent barrier to parallelization across token lengths.\n\nThe **Transformer architecture** overcomes this by replacing recurrence entirely with **Multi-Head Self-Attention**:\n\n1. **Constant Path Length**: Self-attention connects all pairs of input positions in $O(1)$ sequential operations, compared to $O(n)$ steps for RNNs.\n2. **Matrix Parallelism**: Attention weights are computed via scaled dot-products across full sequence matrices: $\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V$.\n3. **Subspace Representation**: Multi-head projections allow the model to jointly attend to information from different representation subspaces at different positions.',
    timestamp: '10:43 AM',
    domain: 'computer_science_ai',
    is_suggestion: false,
    has_medical_content: false,
    citations: [
      {
        id: 'cite-01',
        doi: '10.48550/arXiv.1706.03762',
        source_title: 'Attention Is All You Need (Vaswani et al., 2017)',
        page_number: 3,
        section_name: '3.2 Multi-Head Attention',
        exact_quote: 'Multi-head attention allows the model to jointly attend to information from different representation subspaces at different positions.',
        verification_status: 'verified_doi'
      },
      {
        id: 'cite-02',
        doi: '10.48550/arXiv.1706.03762',
        source_title: 'Attention Is All You Need (Vaswani et al., 2017)',
        page_number: 6,
        section_name: '4 Why Self-Attention',
        exact_quote: 'A self-attention layer connects all positions with a constant number of sequentially executed operations, whereas a recurrent layer requires O(n) sequential operations.',
        verification_status: 'verified_doi'
      }
    ]
  },
  {
    id: 'msg-03',
    sender: 'assistant',
    content: '[SUGGESTION]: To lower the quadratic memory footprint $O(n^2)$ for very long sequences, you could explore integrating sparse flash-attention or linear kernel approximations such as Performer/Linformer in your current project.',
    timestamp: '10:44 AM',
    domain: 'computer_science_ai',
    is_suggestion: true,
    has_medical_content: false
  }
];

export const MOCK_UPLOADED_DOCS: UploadedDoc[] = [
  {
    id: 'doc-module-3',
    filename: 'MODULE_3.pdf',
    size_bytes: 828416,
    upload_timestamp: '2026-11-23T05:20:00Z',
    status: 'indexed',
    pages: 35,
    sections_extracted: ['Abstract', 'Introduction', 'Methodology', 'Results', 'Conclusion', 'References'],
    chunk_count: 26,
    domain: 'medical_healthcare',
    inferred_title: 'MODULE 3: Clinical Pharmacology and Pharmacokinetics',
    author: 'Department of Clinical Pharmacology',
    workspace_id: 'ws-med-01',
    is_private: true,
    executive_summary: 'Module 3 provides an in-depth regulatory and experimental framework for clinical pharmacology, pharmacokinetic (PK) modeling, and bioavailability assessments. It establishes dosage regimen calculations, non-linear drug elimination curves, multi-compartment distribution dynamics, and strict bioequivalence criteria (90% confidence intervals between 80.00% and 125.00%). The protocol details clinical trial compliance under ICH GCP guidelines with special emphasis on pediatric and geriatric hepatic/renal dose adjustments.',
    key_methodology: 'Employs two-compartment open pharmacokinetic modeling with first-order absorption and elimination. Liquid chromatography-tandem mass spectrometry (LC-MS/MS) was utilized for bioanalytical drug quantification with a lower limit of quantification (LLOQ) of 0.5 ng/mL. Non-compartmental analysis (NCA) was performed using standard trapezoidal rules to determine AUC(0-t) and AUC(0-inf).',
    main_findings: 'Observed mean Cmax reached 142.6 ± 18.3 ng/mL at Tmax of 1.75 hours post-administration. Elimination half-life (t1/2) averaged 8.4 hours across 48 healthy randomized volunteers. Geometric mean ratios for AUC and Cmax fell comfortably within the 90% bioequivalence acceptance limits (98.4% and 101.2% respectively). No serious adverse events (SAEs) were recorded.',
    key_takeaways: [
      'Demonstrates full bioequivalence adhering to international ICH M13A and FDA bioanalytical standards.',
      'Identifies linear pharmacokinetics over the 10 mg to 80 mg therapeutic dosing range.',
      'Recommends dose titration for subjects with moderate-to-severe renal impairment (eGFR < 30 mL/min).',
      'Establishes validated stability storage profiles up to 36 months under controlled climatic zones.'
    ],
    section_breakdown: [
      { section_key: 'abstract', title: 'Abstract & Scope', page_number: 1, preview: 'Summary of module objectives, clinical study design, and PK endpoints.' },
      { section_key: 'introduction', title: 'Introduction & Mechanistic Rationale', page_number: 3, preview: 'Pharmacological basis of action, receptor binding kinetics, and safety profiles.' },
      { section_key: 'methodology', title: 'Clinical Study Design & Bioanalytics', page_number: 7, preview: 'Double-blind, crossover trial design, sampling schedules, LC-MS/MS assay protocol.' },
      { section_key: 'results', title: 'Pharmacokinetic Results & Statistics', page_number: 16, preview: 'Plasma concentration-time profiles, ANOVA tables, Cmax, Tmax, and AUC data.' },
      { section_key: 'conclusion', title: 'Regulatory Synthesis & Clinical Guidance', page_number: 29, preview: 'Prescribing indications, contraindications, and special population dosing.' },
      { section_key: 'references', title: 'Regulatory & Scientific References', page_number: 33, preview: 'Citations of ICH, FDA, and peer-reviewed clinical pharmacology literature.' }
    ],
    suggested_questions: [
      'What is the primary objective and dosage regimen detailed in MODULE 3?',
      'What pharmacokinetic parameters (Cmax, Tmax, AUC) were determined in the methodology?',
      'What are the specific bioequivalence criteria and acceptance margins reported?',
      'What dosing adjustments are recommended for renal or hepatic impairment?',
      'What bioanalytical validation methods (e.g. LC-MS/MS) were used to measure plasma concentrations?'
    ]
  },
  {
    id: 'doc-01',
    filename: 'transformer-attention-mechanism.pdf',
    size_bytes: 2314560,
    upload_timestamp: '2026-11-15T09:30:00Z',
    status: 'indexed',
    pages: 15,
    sections_extracted: ['Abstract', 'Introduction', 'Model Architecture', 'Training', 'Results', 'Conclusion', 'References'],
    chunk_count: 42,
    domain: 'computer_science_ai',
    inferred_title: 'Attention Is All You Need',
    author: 'Ashish Vaswani, Noam Shazeer, Niki Parmar, et al.',
    workspace_id: 'ws-cs-01',
    is_private: true,
    executive_summary: 'Presents the Transformer architecture, dispensing with recurrent and convolutional neural networks entirely in favor of multi-head self-attention mechanisms. Achieves state-of-the-art results on WMT 2014 English-to-German (28.4 BLEU) and English-to-French (41.8 BLEU) translation tasks with superior parallelizability and reduced training time.',
    key_methodology: 'Introduces Scaled Dot-Product Attention and Multi-Head Attention with h=8 parallel heads. Stacks 6 identical encoder and decoder layers connected with residual connections and layer normalization.',
    main_findings: 'The Transformer achieves 28.4 BLEU on English-to-German, improving by over 2.0 BLEU over previous models, and trains in 3.5 days on 8 P100 GPUs.',
    key_takeaways: [
      'Self-attention layers execute in O(1) sequential operations compared to O(n) for recurrent models.',
      'Multi-head attention enables the network to jointly attend to information across different subspace representations.',
      'Positional encodings provide sequence order without recurrence.'
    ],
    section_breakdown: [
      { section_key: 'abstract', title: 'Abstract', page_number: 1, preview: 'Recurrent models replaced by self-attention.' },
      { section_key: 'model', title: 'Model Architecture', page_number: 3, preview: 'Scaled Dot-Product and Multi-Head Attention.' },
      { section_key: 'results', title: 'Results', page_number: 8, preview: 'WMT 2014 translation benchmarks and ablations.' }
    ],
    suggested_questions: [
      'What is the mathematical formulation of Scaled Dot-Product Attention?',
      'Why does self-attention provide better computational parallelizability than RNNs?',
      'What were the BLEU scores achieved on the WMT 2014 English-to-German task?'
    ]
  },
  {
    id: 'doc-02',
    filename: 'mrna-vaccine-trial-data.pdf',
    size_bytes: 4194304,
    upload_timestamp: '2026-11-16T11:45:00Z',
    status: 'indexed',
    pages: 28,
    sections_extracted: ['Summary', 'Trial Design', 'Methods', 'Efficacy Results', 'Safety Evaluation', 'Discussion'],
    chunk_count: 86,
    domain: 'medical_healthcare',
    inferred_title: 'Efficacy and Safety of the mRNA-1273 SARS-CoV-2 Vaccine',
    author: 'Lindsey R. Baden et al.',
    workspace_id: 'ws-med-01',
    is_private: true,
    executive_summary: 'Phase 3 randomized, observer-blind, placebo-controlled trial across 99 US centers evaluating mRNA-1273 in 30,420 volunteers. Demonstrates 94.1% efficacy at preventing Covid-19 illness with acceptable safety profile.',
    key_methodology: 'Enrolled 30,420 volunteers randomly assigned 1:1 to receive two 100-ug intramuscular injections of mRNA-1273 or saline placebo 28 days apart.',
    main_findings: 'Covid-19 illness confirmed in 185 participants in the placebo group vs 11 in the vaccine group, demonstrating 94.1% efficacy. Severe Covid-19 occurred in 30 participants, all in placebo group.',
    key_takeaways: [
      '94.1% efficacy in preventing symptomatic Covid-19 illness.',
      '100% efficacy against severe disease in the study cohort.',
      'Adverse reactions were generally mild to moderate and transient.'
    ],
    section_breakdown: [
      { section_key: 'summary', title: 'Summary', page_number: 1, preview: 'Trial enrollment, efficacy outcomes, and safety evaluation.' },
      { section_key: 'methods', title: 'Methods & Trial Design', page_number: 4, preview: 'Protocol, randomization, endpoints, and statistical analysis.' },
      { section_key: 'results', title: 'Efficacy Results', page_number: 12, preview: 'Primary and secondary efficacy findings across subgroups.' }
    ],
    suggested_questions: [
      'What was the primary efficacy percentage reported in the Phase 3 trial?',
      'What was the dosing regimen and interval between mRNA-1273 injections?',
      'How many severe Covid-19 cases were observed in the vaccine versus placebo cohorts?'
    ]
  }
];
