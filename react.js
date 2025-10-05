import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
    Loader2, Zap, Layout, Code, Home, LogOut, LogIn, UserPlus, 
    MessageSquare, Lightbulb, TrendingUp, Cpu, RefreshCw, Server, 
    FileText, Save, History, ChevronRight, Sparkles, Wand2, Search, PlusCircle, CreditCard, Clock, Edit
} from 'lucide-react';

// =================================================================================
// FIREBASE IMPORTS (Necessary for React component)
// =================================================================================
import { initializeApp } from 'firebase/app';
import { 
    getAuth, 
    signInAnonymously, 
    signInWithCustomToken, 
    onAuthStateChanged, 
    createUserWithEmailAndPassword, 
    signInWithEmailAndPassword,
    signOut 
} from 'firebase/auth';
import { 
    getFirestore, 
    doc, 
    getDoc, 
    setDoc, 
    updateDoc, 
    collection, 
    query, 
    onSnapshot, 
    runTransaction,
    serverTimestamp,
    addDoc,
    setLogLevel
} from 'firebase/firestore';

// =================================================================================
// 1. CONFIGURATION & CORE UTILITIES
// =================================================================================

// Constants
const GEMINI_API_KEY = ''; 
// ENHANCEMENT 1: Increased daily free credits for a better experience.
const DAILY_FREE_CREDITS = 10; 
const MAX_RETRIES = 3;

// Global Firebase variables provided by the environment
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? initialAuthToken : null;

// Helper for Exponential Backoff (for API calls)
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// =================================================================================
// 2. FIREBASE AUTH AND DATA HOOK
// =================================================================================

let db, auth;

const useAuthAndData = () => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [credits, setCredits] = useState(0); 
    const [isAuthReady, setIsAuthReady] = useState(false);
    const [projectHistory, setProjectHistory] = useState([]);

    // --- Firebase Initialization and Authentication ---
    useEffect(() => {
        try {
            const app = initializeApp(firebaseConfig);
            db = getFirestore(app);
            auth = getAuth(app);
            setLogLevel('debug'); // Enable Firestore logging

            const authenticate = async () => {
                try {
                    if (initialAuthToken) {
                        await signInWithCustomToken(auth, initialAuthToken);
                    } else {
                        await signInAnonymously(auth);
                    }
                } catch (error) {
                    console.error("Firebase initial auth failed:", error);
                    // Fallback to anonymous if custom token fails
                    await signInAnonymously(auth);
                }
            };
            
            authenticate();
            
            // Listener for auth state changes
            const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
                setUser(currentUser);
                setLoading(false);
                setIsAuthReady(true);
            });

            return () => unsubscribe();
        } catch (e) {
            console.error("Firebase initialization error:", e);
            setLoading(false);
            setIsAuthReady(true);
        }
    }, []);

    const userId = user?.uid;

    // --- Data Listeners (Credits and Projects) ---
    useEffect(() => {
        if (!isAuthReady || !userId) return;

        // 1. Listen for Credits (ENHANCEMENT: Implement Daily Reset Logic)
        const userDocRef = doc(db, 'artifacts', appId, 'users', userId, 'profile', 'data');
        const unsubscribeCredits = onSnapshot(userDocRef, async (docSnap) => {
            if (!docSnap.exists()) {
                // Initial document creation
                await setDoc(userDocRef, { credits: DAILY_FREE_CREDITS, lastCreditReset: serverTimestamp(), createdAt: serverTimestamp() }, { merge: true })
                    .then(() => setCredits(DAILY_FREE_CREDITS))
                    .catch(e => console.error("Error setting initial credits:", e));
                return;
            }

            const data = docSnap.data();
            let currentCredits = data.credits || 0;
            const lastReset = data.lastCreditReset?.toDate();

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            let needsReset = false;
            
            // Check if reset is needed (if last reset was yesterday or earlier)
            if (lastReset) {
                const lastResetDay = new Date(lastReset);
                lastResetDay.setHours(0, 0, 0, 0);
                needsReset = lastResetDay.getTime() < today.getTime();
            } else {
                // If lastCreditReset doesn't exist, assume a reset is needed
                needsReset = true; 
            }

            if (needsReset) {
                console.log("Performing daily credit reset.");
                
                // Reset credits to the daily max if they are below it
                const newCredits = Math.max(currentCredits, DAILY_FREE_CREDITS);
                
                try {
                    // Update the credits and the reset timestamp
                    await updateDoc(userDocRef, {
                        credits: newCredits,
                        lastCreditReset: serverTimestamp()
                    });
                    setCredits(newCredits);
                } catch (e) {
                    console.error("Failed to perform daily credit reset update:", e);
                    setCredits(currentCredits); // Fallback to current state
                }

            } else {
                setCredits(currentCredits);
            }
        }, (error) => console.error("Error listening to credits:", error));


        // 2. Listen for Project History
        const projectsColRef = collection(db, 'artifacts', appId, 'users', userId, 'projects');
        // NOTE: Firestore orderBy() is complex; we fetch and sort in memory instead.
        const projectsQuery = query(projectsColRef); 

        const unsubscribeProjects = onSnapshot(projectsQuery, (snapshot) => {
            const projects = snapshot.docs
                .map(doc => ({ id: doc.id, ...doc.data() }))
                .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)); // Sort by creation time descending

            setProjectHistory(projects);
        }, (error) => console.error("Error listening to projects:", error));

        return () => {
            unsubscribeCredits();
            unsubscribeProjects();
        };

    }, [isAuthReady, userId]);

    // --- Auth Handlers using Firebase ---

    const handleSignUp = useCallback(async (email, password) => {
        try {
            await createUserWithEmailAndPassword(auth, email, password);
            return { success: true, message: 'Signup successful! Redirecting...' };
        } catch (error) {
            console.error("Signup error:", error);
            return { success: false, message: `Signup failed: ${error.message}` };
        }
    }, [auth]);

    const handleLogin = useCallback(async (email, password) => {
        try {
            await signInWithEmailAndPassword(auth, email, password);
            return { success: true, message: 'Login successful! Redirecting...' };
        } catch (error) {
            console.error("Login error:", error);
            return { success: false, message: `Login failed: ${error.message}` };
        }
    }, [auth]);

    const handleLogout = useCallback(async () => {
        try {
            await signOut(auth);
            // After signing out, sign back in anonymously to maintain a session
            await signInAnonymously(auth); 
        } catch (error) {
            console.error("Logout error:", error);
        }
    }, [auth]);
    
    // --- Credit Handler using Firestore Transaction ---
    const useCredit = useCallback(async (amount = 1) => {
        if (!db || !userId) return false;
        
        const userDocRef = doc(db, 'artifacts', appId, 'users', userId, 'profile', 'data');

        try {
            let newCredits = 0;
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(userDocRef);

                if (!docSnap.exists()) {
                    throw new Error("User profile not found. Cannot deduct credit.");
                }

                const currentCredits = docSnap.data().credits || 0;
                if (currentCredits < amount) {
                    throw new Error("Insufficient credits.");
                }

                newCredits = currentCredits - amount;
                transaction.update(userDocRef, { credits: newCredits });
            });

            // State will be updated via the onSnapshot listener
            return true; 
        } catch (error) {
            console.error("Credit transaction failed:", error.message);
            return false;
        }
    }, [userId]);

    // --- Project Persistence Function ---
    const saveProject = useCallback(async (prompt, files) => {
        if (!db || !userId || files.length === 0) return;

        try {
            const projectsColRef = collection(db, 'artifacts', appId, 'users', userId, 'projects');
            await addDoc(projectsColRef, {
                prompt: prompt,
                files: JSON.parse(JSON.stringify(files)), // Ensure files are clean objects
                createdAt: serverTimestamp(),
            });
        } catch (error) {
            console.error("Failed to save project to Firestore:", error);
        }
    }, [userId]);

    return {
        user,
        loading,
        credits,
        useCredit,
        handleLogin,
        handleSignUp,
        handleLogout,
        userId,
        projectHistory,
        saveProject,
        isAuthReady,
        db // Expose db instance if needed elsewhere
    };
};

// =================================================================================
// 3. GEMINI API CALLERS & STRUCTURED OUTPUT 
// =================================================================================

const fileSchema = {
    type: "ARRAY",
    description: "An array of files composing the web application project.",
    items: {
        type: "OBJECT",
        properties: {
            filename: { type: "STRING", description: "The relative path and name of the file (e.g., 'index.html', 'api/index.py', 'vercel.json')." },
            language: { type: "STRING", description: "The programming language or file type (e.g., 'html', 'python', 'javascript', 'json', 'ruby', 'css')." },
            content: { type: "STRING", description: "The complete, well-commented content of the file." }
        },
        required: ["filename", "language", "content"]
    }
};

const seoSchema = {
    type: "OBJECT",
    properties: {
        title: { type: "STRING", description: "A concise, engaging title for the website's main page." },
        description: { type: "STRING", description: "A compelling, keyword-rich meta description for search engines (150-160 characters)." },
        keywords: { type: "STRING", description: "A comma-separated list of 5-10 relevant keywords." },
        marketingHeadline: { type: "STRING", description: "A strong marketing headline for the homepage (e.g., h1 content)." },
        callToAction: { type: "STRING", description: "A clear, actionable call-to-action phrase." }
    },
    required: ["title", "description", "keywords", "marketingHeadline", "callToAction"]
};

// ... callGeminiApi, callDrillyApi, callRefineCodeApi (omitted for brevity, assume they are present and correct)

async function callGeminiApi(prompt) {
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${GEMINI_API_KEY}`;
    
    const systemPrompt = `You are a world-class AI full-stack application architect. Based on the user's request, you must design and output the complete file structure for a web application ready for Vercel deployment.
    1. The response MUST be a single JSON object (no markdown fences) conforming to the provided schema.
    2. The project MUST include at least three files:
        a) A Frontend file named 'index.html', using modern, responsive design and Tailwind CSS via CDN.
        b) A simple Backend Serverless function file, for example, 'api/index.py' (using Python, Ruby, or Node.js based on the prompt, default to Python if not specified). This function should handle a simple API route (e.g., 'GET /api/hello').
        c) A Vercel deployment configuration file named 'vercel.json'.
    3. Ensure all generated code is runnable and uses modern practices.`;

    const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: {
            responseMimeType: "application/json",
            responseSchema: fileSchema,
        }
    };

    try {
        let response;
        for (let i = 0; i < MAX_RETRIES; i++) {
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) break;
            if (i < MAX_RETRIES - 1) await delay(Math.pow(2, i) * 1000);
        }

        if (!response || !response.ok) throw new Error(`API returned status ${response.status}`);

        const result = await response.json();
        const jsonText = result.candidates?.[0]?.content?.parts?.[0]?.text;
        
        if (!jsonText) throw new Error('API returned no structured content.');
        
        return JSON.parse(jsonText); 

    } catch (error) {
        console.error("Gemini Full-Stack API Error:", error);
        return [{
            filename: "error.txt",
            language: "text",
            content: `Generation Failed: ${error.message}`
        }];
    }
}

async function callDrillyApi(prompt) {
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${GEMINI_API_KEY}`;
    
    const systemPromptDrilly = `You are Drilly, an expert AI application critique and enhancement agent. Your goal is to analyze the user's prompt or the concept of their generated website and offer three concrete, actionable, and creative suggestions for improvements or add-ons, focusing on full-stack architecture and Vercel deployment best practices.
    1. Suggestions must be concise and use modern web development terminology (Tailwind CSS, serverless functions, CI/CD, deployment strategy).
    2. Format your response as a numbered list of three points.
    3. Do NOT output any code blocks. Focus only on advice.`;

    const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: systemPromptDrilly }] },
    };

    try {
        let response;
        for (let i = 0; i < MAX_RETRIES; i++) {
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) break;
            if (i < MAX_RETRIES - 1) await delay(Math.pow(2, i) * 1000);
        }

        if (!response || !response.ok) throw new Error(`API returned status ${response.status}`);

        const result = await response.json();
        return result.candidates?.[0]?.content?.parts?.[0]?.text || 'Error: Could not retrieve suggestions.';

    } catch (error) {
        console.error("Drilly API Error:", error);
        return 'Drilly is currently unavailable. Please check the network connection or API key.';
    }
}

async function callRefineCodeApi(filename, content) {
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${GEMINI_API_KEY}`;
    const language = filename.split('.').pop() || 'text';

    const systemPromptRefine = `You are a world-class code reviewer and optimizer. Your task is to review the provided code snippet from a file named '${filename}' (${language} language) and improve it. 
    Focus on:
    1. Adding comprehensive, useful comments.
    2. Implementing error handling (e.g., try/except or try/catch) if missing.
    3. Optimizing for performance or readability.
    4. Ensuring compliance with modern coding standards (e.g., Python PEP 8, modern JavaScript).
    
    You MUST return ONLY the complete, optimized code for this single file. Do NOT include any explanations, markdown headers, or surrounding text/markdown fences.`;

    const userQuery = `Refine and optimize the following code for the file '${filename}':\n\n${content}`;

    const payload = {
        contents: [{ parts: [{ text: userQuery }] }],
        systemInstruction: { parts: [{ text: systemPromptRefine }] },
    };

    try {
        let response;
        for (let i = 0; i < MAX_RETRIES; i++) {
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) break;
            if (i < MAX_RETRIES - 1) await delay(Math.pow(2, i) * 1000);
        }

        if (!response || !response.ok) throw new Error(`API returned status ${response.status}`);

        const result = await response.json();
        // The LLM is instructed to return *only* the code string
        let refinedCode = result.candidates?.[0]?.content?.parts?.[0]?.text || '';
        
        // Clean up any stray markdown fences or language identifiers that the model might add
        refinedCode = refinedCode.replace(/```[a-z]*\n?/g, '').replace(/```$/g, '').trim();

        if (!refinedCode) throw new Error('API returned no code content.');
        
        return refinedCode;

    } catch (error) {
        console.error("Gemini Code Refinement API Error:", error);
        throw new Error(`Code refinement failed: ${error.message}`);
    }
}

// NEW FUNCTION: Targeted Code Editing API
async function callEditFileApi(filename, content, instructions) {
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${GEMINI_API_KEY}`;
    const language = filename.split('.').pop() || 'text';

    const systemPromptEdit = `You are a highly efficient, targeted file editor. The user provides specific instructions to apply to the content of a single file named '${filename}' (${language} language).
    
    Your task is to apply the instructions perfectly and return ONLY the complete, updated code for that single file.
    
    Instructions to follow: "${instructions}"
    
    You MUST return ONLY the complete, fully updated code. Do NOT include any explanations, markdown headers, or surrounding text/markdown fences.`;

    const userQuery = `Apply the following instructions to the code for the file '${filename}'. Ensure the resulting code is complete and runnable:\n\n${content}`;

    const payload = {
        contents: [{ parts: [{ text: userQuery }] }],
        systemInstruction: { parts: [{ text: systemPromptEdit }] },
    };

    try {
        let response;
        for (let i = 0; i < MAX_RETRIES; i++) {
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) break;
            if (i < MAX_RETRIES - 1) await delay(Math.pow(2, i) * 1000);
        }

        if (!response || !response.ok) throw new Error(`API returned status ${response.status}`);

        const result = await response.json();
        let editedCode = result.candidates?.[0]?.content?.parts?.[0]?.text || '';
        
        editedCode = editedCode.replace(/```[a-z]*\n?/g, '').replace(/```$/g, '').trim();

        if (!editedCode) throw new Error('API returned no code content.');
        
        return editedCode;

    } catch (error) {
        console.error("Gemini Targeted Edit API Error:", error);
        throw new Error(`Targeted editing failed: ${error.message}`);
    }
}

async function callSeoGeneratorApi(htmlContent) {
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${GEMINI_API_KEY}`;
    
    const systemPromptSeo = `You are an expert SEO and digital marketing specialist. Analyze the provided HTML content and generate five essential marketing elements: a concise title, a keyword-rich meta description (150-160 chars), relevant keywords, a strong marketing headline, and a clear call-to-action.
    Your response MUST be a single JSON object (no markdown fences) conforming strictly to the provided schema.`;

    const userQuery = `Analyze the semantic content of the following HTML to generate SEO metadata and marketing copy:\n\n${htmlContent}`;

    const payload = {
        contents: [{ parts: [{ text: userQuery }] }],
        systemInstruction: { parts: [{ text: systemPromptSeo }] },
        generationConfig: {
            responseMimeType: "application/json",
            responseSchema: seoSchema,
        }
    };

    try {
        let response;
        for (let i = 0; i < MAX_RETRIES; i++) {
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) break;
            if (i < MAX_RETRIES - 1) await delay(Math.pow(2, i) * 1000);
        }

        if (!response || !response.ok) throw new Error(`API returned status ${response.status}`);

        const result = await response.json();
        const jsonText = result.candidates?.[0]?.content?.parts?.[0]?.text;
        
        if (!jsonText) throw new Error('API returned no structured content.');
        
        // Return parsed JSON 
        return JSON.parse(jsonText); 

    } catch (error) {
        console.error("Gemini SEO API Error:", error);
        throw new Error(`SEO generation failed: ${error.message}`);
    }
}

async function callCodeChatApi(userMessage, generatedFiles) {
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${GEMINI_API_KEY}`;
    
    // Convert generatedFiles into a single context string
    const codeContext = generatedFiles.map(file => 
        `--- File: ${file.filename} (${file.language}) ---\n${file.content}\n--- End of ${file.filename} ---\n`
    ).join('\n\n');

    const systemPromptChat = `You are the Code Genie, an expert AI specialized in full-stack web development and Vercel deployment. Your task is to answer user questions based *only* on the provided project context.
    
    CONTEXT:
    The user's current project consists of the following files:
    
    ${codeContext}
    
    INSTRUCTIONS:
    1. Answer the user's question clearly and concisely.
    2. Reference specific file names and code snippets from the CONTEXT when helpful.
    3. Do not generate code outside of necessary snippets to illustrate a point.
    4. If the question relates to deployment, focus on Vercel deployment of these specific file types.
    5. Maintain a professional, knowledgeable, and helpful tone. Format important terms in bold using double asterisks (**).`;

    const payload = {
        contents: [{ role: "user", parts: [{ text: userMessage }] }],
        systemInstruction: { parts: [{ text: systemPromptChat }] },
    };

    try {
        let response;
        for (let i = 0; i < MAX_RETRIES; i++) {
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) break;
            if (i < MAX_RETRIES - 1) await delay(Math.pow(2, i) * 1000);
        }

        if (!response || !response.ok) throw new Error(`API returned status ${response.status}`);

        const result = await response.json();
        return result.candidates?.[0]?.content?.parts?.[0]?.text || 'Error: Could not retrieve a response from the Code Genie.';

    } catch (error) {
        console.error("Code Chat API Error:", error);
        return `Code Genie is currently unavailable. Error: ${error.message}`;
    }
}


// =================================================================================
// 4. PROGRESS TRACKER HOOK
// =================================================================================

const PROGRESS_STEPS = [
    { text: "1. Architecting the full-stack project structure...", progress: 20 },
    { text: "2. Generating modern Tailwind CSS frontend (index.html)...", progress: 50 },
    { text: "3. Crafting the serverless backend logic (e.g., api/index.py)...", progress: 80 },
    { text: "4. Finalizing Vercel deployment configuration (vercel.json)...", progress: 95 },
    { text: "5. Delivery complete! Review files below.", progress: 100 }
];

/**
 * Custom hook to simulate AI progress since the API is non-streaming.
 */
const useProgressTracker = (isGenerating) => {
    const [progress, setProgress] = useState(0);
    const [statusText, setStatusText] = useState("");
    const TOTAL_DURATION_MS = 8000; // 8 seconds simulation

    useEffect(() => {
        if (!isGenerating) {
            setProgress(0);
            setStatusText("");
            return;
        }

        let stepIndex = 0;
        const startTime = Date.now();

        const interval = setInterval(() => {
            const elapsedTime = Date.now() - startTime;
            
            // Determine which step we should be on based on elapsed time vs. target progress
            const currentStep = PROGRESS_STEPS[stepIndex];

            // Advance to the next step if we have passed the time target for the current step (or the next step's target)
            if (stepIndex < PROGRESS_STEPS.length - 1) {
                 const nextStepTargetTime = TOTAL_DURATION_MS * PROGRESS_STEPS[stepIndex + 1].progress / 100;
                 if (elapsedTime >= nextStepTargetTime - 1000) {
                     stepIndex++;
                 }
            }


            // Calculate a smooth progression curve up to the current step's target
            const targetProgress = PROGRESS_STEPS[stepIndex].progress;
            
            let simulatedProgress = Math.min(targetProgress, Math.floor(elapsedTime / TOTAL_DURATION_MS * 98));
            
            // Ensure status text updates immediately upon step change
            setStatusText(PROGRESS_STEPS[stepIndex].text);

            setProgress(simulatedProgress);

            if (elapsedTime >= TOTAL_DURATION_MS || simulatedProgress >= 99) {
                // If generation finishes, the actual result comes back, and isLoading turns false.
                // We stop the simulation here to prevent visual clash, but let the final API call handle 100%.
                clearInterval(interval);
            }

        }, 100); // Update every 100ms for smooth animation

        return () => clearInterval(interval);
    }, [isGenerating]);

    // When generation completes, snap to 100% and final status
    if (!isGenerating && progress > 0 && progress < 100) {
        setProgress(100);
        setStatusText(PROGRESS_STEPS[PROGRESS_STEPS.length - 1].text);
    }

    return { progress, statusText };
};


// =================================================================================
// 5. COMPONENTS
// =================================================================================


/**
 * Component for Login and Signup forms.
 */
const AuthComponent = ({ type, onLogin, onSignup, setView }) => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [message, setMessage] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const isLogin = type === 'login';

    const handleSubmit = async (e) => {
        e.preventDefault();
        setMessage('');
        setIsLoading(true);

        const handler = isLogin ? onLogin : onSignup;
        const result = await handler(email, password);

        setMessage(result.message);
        setIsLoading(false);
    };

    return (
        <div className="w-full max-w-lg p-8 bg-white rounded-2xl shadow-2xl border border-gray-100 mx-4">
            <h2 className="text-3xl font-extrabold text-gray-900 mb-6 text-center">
                {isLogin ? 'Log In to Build' : 'Create Your Account'}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                    <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        className="w-full px-4 py-2 border border-gray-300 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 transition duration-150"
                        placeholder="you@example.com"
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
                    <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        className="w-full px-4 py-2 border border-gray-300 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 transition duration-150"
                        placeholder="••••••••"
                    />
                </div>
                <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full flex justify-center py-3 px-4 border border-transparent rounded-xl shadow-md text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {isLoading ? <Loader2 className="animate-spin mr-2 h-5 w-5" /> : null}
                    {isLogin ? 'Sign In' : 'Create Account'}
                </button>
            </form>
            {message && (
                <div className={`mt-4 p-3 text-sm rounded-xl font-medium ${message.includes('successful') ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                    {message}
                </div>
            )}
            <div className="mt-6 text-center text-sm">
                <button 
                    onClick={() => setView(isLogin ? 'signup' : 'login')}
                    className="text-indigo-600 hover:text-indigo-800 font-medium transition duration-150"
                >
                    {isLogin ? "Don't have an account? Sign Up" : "Already have an account? Log In"}
                </button>
            </div>
        </div>
    );
};

/**
 * NEW: Typing Effect Component
 */
const TypingEffect = ({ words }) => {
    const [index, setIndex] = useState(0);
    const [subIndex, setSubIndex] = useState(0);
    const [blink, setBlink] = useState(true);
    const [isDeleting, setIsDeleting] = useState(false);

    // Typing speed controls
    const TYPING_SPEED = 150;
    const DELETING_SPEED = 75;
    const PAUSE_TIME = 2000;

    useEffect(() => {
        if (!words || words.length === 0) return;

        // Current word being processed
        const currentWord = words[index % words.length];

        // Typing logic
        if (!isDeleting && subIndex < currentWord.length) {
            const timeout = setTimeout(() => {
                setSubIndex(subIndex + 1);
            }, TYPING_SPEED);
            return () => clearTimeout(timeout);
        }

        // Deleting logic
        if (isDeleting && subIndex > 0) {
            const timeout = setTimeout(() => {
                setSubIndex(subIndex - 1);
            }, DELETING_SPEED);
            return () => clearTimeout(timeout);
        }

        // Switching state (start deleting or move to next word)
        if (subIndex === currentWord.length && !isDeleting) {
            const timeout = setTimeout(() => {
                setIsDeleting(true);
            }, PAUSE_TIME);
            return () => clearTimeout(timeout);
        }

        if (subIndex === 0 && isDeleting) {
            setIsDeleting(false);
            setIndex(index + 1);
        }
    }, [subIndex, index, isDeleting, words]);
    
    // Blinking cursor effect independent of typing
    useEffect(() => {
        const blinkInterval = setInterval(() => {
            setBlink(prev => !prev);
        }, 500);

        return () => clearInterval(blinkInterval);
    }, []);

    return (
        <span className="font-mono text-indigo-600 font-extrabold text-shadow-lg transition-colors duration-300">
            {words[index % words.length]?.substring(0, subIndex)}
            <span className={`border-r-4 border-indigo-600 ${blink ? 'opacity-100' : 'opacity-0'} transition-opacity`}>&nbsp;</span>
        </span>
    );
};

/**
 * Landing Page Component
 */
const LandingPage = ({ setView }) => {
    const [prompt, setPrompt] = useState('A sleek, dark-mode website for a portfolio focusing on 3D graphics, with a contact form.');
    
    const typingWords = useMemo(() => [
        "Your Next Portfolio Site",
        "A Vercel-Ready Landing Page",
        "A Serverless API Backend (Python/Node)",
        "An Instant Micro-SaaS App",
        "A Responsive E-commerce Layout",
    ], []);


    return (
        <div className="min-h-screen pt-12 md:pt-24 flex flex-col items-center justify-center bg-transparent p-4">
            
            {/* Hero Section */}
            <h1 className="text-5xl md:text-7xl font-extrabold text-gray-900 text-center mb-6 max-w-5xl leading-tight">
                Instantly Build 
                <span className="block text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-purple-600 py-2">
                    Full-Stack Web Apps
                </span> 
                with Gemini AI
            </h1>

            {/* Drilly AI Feature Tease */}
            <h2 className="text-2xl md:text-3xl text-gray-700 font-semibold text-center mb-10 max-w-4xl h-10">
                Drilly AI can craft: <TypingEffect words={typingWords} />
            </h2>
            
            {/* Value Props Section */}
            <div className="flex flex-wrap justify-center gap-6 mb-12">
                {[
                    { icon: Code, text: "Vercel-Ready Source Code" },
                    { icon: Zap, text: "Blazing Fast Generation" },
                    { icon: Server, text: "Frontend + Serverless Backend" },
                    { icon: Sparkles, text: "Gemini AI Code Refinement" },
                    { icon: TrendingUp, text: "Drilly AI Optimization Suggestions" }
                ].map((item, index) => (
                    <div key={index} className="flex flex-col items-center text-center max-w-[150px] p-3 bg-white rounded-xl shadow-md border border-gray-100">
                        <item.icon className="w-8 h-8 text-indigo-500 mb-2 p-1 bg-indigo-100 rounded-full" />
                        <p className="text-sm font-medium text-gray-700">{item.text}</p>
                    </div>
                ))}
            </div>

            <div className="w-full max-w-4xl p-8 bg-white rounded-3xl shadow-2xl border border-gray-100 transform hover:shadow-3xl transition duration-500">
                <label htmlFor="landing-prompt" className="block text-xl font-bold text-gray-800 mb-4 flex items-center">
                    <Lightbulb className="w-6 h-6 mr-3 text-yellow-500" />
                    Describe Your Dream Application Below
                </label>
                <textarea
                    id="landing-prompt"
                    rows="4"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    className="w-full p-4 border-2 border-gray-300 rounded-xl focus:ring-purple-500 focus:border-purple-500 text-base resize-none transition duration-200 shadow-inner"
                    placeholder="E.g., A minimalist e-commerce page for custom coffee beans with a Python serverless function to handle checkout."
                ></textarea>

                <div className="mt-6 text-center">
                    <button
                        onClick={() => setView('login')}
                        className="flex items-center justify-center mx-auto py-3 px-10 rounded-xl shadow-xl text-xl font-bold text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-4 focus:ring-green-300 transition duration-300 transform hover:scale-[1.02] active:scale-[0.98]"
                    >
                        <LogIn className="w-6 h-6 mr-3" />
                        Log In to Generate ({DAILY_FREE_CREDITS} Free Credits)
                    </button>
                    <p className="mt-4 text-sm text-gray-500 font-medium">
                        * Access the Code Genie and Drilly AI agent inside the dashboard.
                    </p>
                </div>
            </div>
        </div>
    );
};

/**
 * Drilly AI Agent Component for Suggestions
 */
const DrillyAgent = ({ currentPrompt, generatedFiles }) => {
    const [suggestions, setSuggestions] = useState('Click "Get Drilly Advice" to see suggestions!');
    const [isLoading, setIsLoading] = useState(false);
    
    // Provide file structure context for better critique
    const fileNames = generatedFiles.map(f => f.filename).join(', ');
    const context = `Analyze the following application context to provide constructive advice.
    Last Prompt: "${currentPrompt}"
    Generated Files: ${fileNames || 'No files generated yet.'}`;

    const getSuggestions = async () => {
        setIsLoading(true);
        setSuggestions('');
        const result = await callDrillyApi(context);
        setSuggestions(result);
        setIsLoading(false);
    };

    return (
        <div className="bg-white p-6 rounded-xl shadow-xl border-t-4 border-t-indigo-500 flex flex-col h-full">
            <h2 className="text-xl font-bold text-gray-800 mb-2 flex items-center">
                <Cpu className="w-5 h-5 mr-2 text-indigo-500" />
                Drilly AI Assistant
            </h2>
            <p className="text-sm text-gray-600 mb-4 border-b pb-4">
                Drilly analyzes your current project and suggests 3 expert enhancements for architecture and deployment.
            </p>

            <button
                onClick={getSuggestions}
                disabled={isLoading}
                className="w-full flex items-center justify-center py-2 px-4 rounded-lg shadow-md text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-300 transition duration-200 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-[1.01]"
            >
                {isLoading ? <Loader2 className="animate-spin mr-2 h-5 w-5" /> : <TrendingUp className="w-5 h-5 mr-2" />}
                {isLoading ? 'Drilling for Ideas...' : 'Get Drilly Advice (0 Credit)'}
            </button>
            
            <div className="mt-4 p-4 bg-gray-50 rounded-lg border border-gray-200 overflow-y-auto flex-grow text-sm whitespace-pre-wrap">
                {isLoading ? (
                    <div className="flex items-center justify-center h-full text-gray-500">
                        <Loader2 className="animate-spin h-6 w-6 mr-2" /> Loading...
                    </div>
                ) : (
                    <p className="text-gray-800 leading-relaxed">{suggestions}</p>
                )}
            </div>
        </div>
    );
};

/**
 * NEW COMPONENT: Targeted Code Editor & Utility Bar
 * Combines code refinement, SEO generation, and the new targeted editing.
 */
const TargetedCodeEditor = ({
    selectedFile,
    generatedFiles,
    setGeneratedFiles,
    useCredit,
    credits,
    saveProject,
    currentPrompt,
    handleCopy
}) => {
    const [isRefining, setIsRefining] = useState(false);
    const [isTargetingEdit, setIsTargetingEdit] = useState(false);
    const [isGeneratingSeo, setIsGeneratingSeo] = useState(false);
    const [editInstructions, setEditInstructions] = useState(''); // NEW: State for targeted edit prompt
    const [message, setMessage] = useState('');
    const [seoResults, setSeoResults] = useState(null);

    const isHtmlFile = selectedFile?.filename.endsWith('.html');
    const codeContent = selectedFile ? selectedFile.content : '';

    const updateFilesState = useCallback((updatedContent) => {
        const updatedFiles = generatedFiles.map(file => 
            file.filename === selectedFile.filename 
                ? { ...file, content: updatedContent } 
                : file
        );
        setGeneratedFiles(updatedFiles);
        saveProject(currentPrompt, updatedFiles); // Save changes immediately
    }, [generatedFiles, selectedFile, setGeneratedFiles, saveProject, currentPrompt]);

    // Handler for Code Refine (existing)
    const handleRefineCode = async () => {
        if (!selectedFile || credits < 1) {
            setMessage("Insufficient credits or no file selected.");
            setTimeout(() => setMessage(''), 3000);
            return;
        }

        setIsRefining(true);
        setMessage(`Refining ${selectedFile.filename} to add comments/error handling...`);
        setSeoResults(null);
        
        const creditUsed = await useCredit(1);
        if (!creditUsed) {
            setMessage("Credit deduction failed.");
            setIsRefining(false);
            return;
        }

        try {
            const refinedContent = await callRefineCodeApi(selectedFile.filename, selectedFile.content);
            updateFilesState(refinedContent);
            setMessage(`${selectedFile.filename} successfully refined and saved!`);
        } catch (error) {
            setMessage(error.message);
        } finally {
            setIsRefining(false);
            setTimeout(() => setMessage(''), 5000);
        }
    };
    
    // Handler for Targeted Edit (NEW FEATURE)
    const handleTargetedEdit = async () => {
        if (!selectedFile || credits < 1 || !editInstructions.trim()) {
            setMessage("Insufficient credits, no file selected, or instructions missing.");
            setTimeout(() => setMessage(''), 3000);
            return;
        }

        setIsTargetingEdit(true);
        setMessage(`Applying targeted edit to ${selectedFile.filename}...`);
        setSeoResults(null);
        
        const creditUsed = await useCredit(1);
        if (!creditUsed) {
            setMessage("Credit deduction failed.");
            setIsTargetingEdit(false);
            return;
        }

        try {
            const editedContent = await callEditFileApi(selectedFile.filename, selectedFile.content, editInstructions.trim());
            updateFilesState(editedContent);
            setEditInstructions(''); // Clear instructions on success
            setMessage(`${selectedFile.filename} successfully updated by AI!`);
        } catch (error) {
            setMessage(error.message);
        } finally {
            setIsTargetingEdit(false);
            setTimeout(() => setMessage(''), 5000);
        }
    };

    // Handler for SEO Generation (existing)
    const handleGenerateSeo = async () => {
        if (!isHtmlFile || credits < 1) {
            setMessage("Insufficient credits or HTML file is not selected.");
            setTimeout(() => setMessage(''), 3000);
            return;
        }

        setIsGeneratingSeo(true);
        setMessage('Generating SEO and marketing copy...');
        
        const creditUsed = await useCredit(1);
        if (!creditUsed) {
            setMessage("Credit deduction failed.");
            setIsGeneratingSeo(false);
            return;
        }

        try {
            const results = await callSeoGeneratorApi(selectedFile.content);
            setSeoResults(results);
            setMessage("SEO and marketing copy generated successfully! Review below.");
        } catch (error) {
            setMessage(error.message);
            setSeoResults(null);
        } finally {
            setIsGeneratingSeo(false);
            setTimeout(() => setMessage(''), 5000);
        }
    };


    return (
        <div className="flex flex-col h-full">
            {/* File Tabs */}
            <div className="flex-shrink-0 p-3 bg-gray-200 border-b border-gray-300 overflow-x-auto whitespace-nowrap">
                <h4 className="text-xs font-bold text-gray-700 mb-1">Generated Files (Vercel Ready)</h4>
                <div className="flex space-x-2">
                    {generatedFiles.map((file, index) => (
                        <button
                            key={index}
                            onClick={() => setSelectedFile(file)}
                            className={`flex items-center px-3 py-1 text-xs font-mono rounded-full transition duration-150 ${selectedFile?.filename === file.filename ? 'bg-indigo-600 text-white shadow-md' : 'bg-gray-100 text-gray-800 hover:bg-gray-300'}`}
                        >
                            <FileText className="w-3 h-3 mr-1" />
                            {file.filename}
                        </button>
                    ))}
                </div>
            </div>

            {/* AI Utility Bar */}
            <div className="flex-shrink-0 p-4 bg-gray-50 border-b border-gray-200">
                <h4 className="text-sm font-bold text-gray-700 mb-3 flex items-center">
                    <Sparkles className="w-4 h-4 mr-2 text-pink-500" />
                    Gemini AI Code Utilities
                </h4>
                <div className="grid grid-cols-3 gap-3">
                    <button
                        onClick={handleRefineCode}
                        disabled={!selectedFile || isRefining || credits < 1 || isTargetingEdit}
                        className="flex items-center justify-center py-2 px-3 rounded-lg text-xs font-semibold text-white bg-pink-500 hover:bg-pink-600 transition duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
                    >
                        {isRefining ? <Loader2 className="animate-spin h-4 w-4 mr-2" /> : <Wand2 className="h-4 w-4 mr-2" />}
                        Code Refine (1 Credit)
                    </button>
                    <button
                        onClick={handleGenerateSeo}
                        disabled={!isHtmlFile || isGeneratingSeo || credits < 1 || isTargetingEdit}
                        className="flex items-center justify-center py-2 px-3 rounded-lg text-xs font-semibold text-white bg-amber-500 hover:bg-amber-600 transition duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
                    >
                        {isGeneratingSeo ? <Loader2 className="animate-spin h-4 w-4 mr-2" /> : <Search className="h-4 w-4 mr-2" />}
                        Generate SEO (1 Credit)
                    </button>
                    {/* Placeholder for Code Genie Chat Toggle (Moved to main controls) */}
                    <div className="flex items-center justify-center py-2 px-3 text-xs text-gray-500">
                        Ask Genie is separate.
                    </div>
                </div>

                {/* Targeted Edit Section (NEW) */}
                <div className="mt-4 pt-4 border-t border-gray-200">
                    <h5 className="text-sm font-bold text-gray-700 mb-2 flex items-center">
                        <Edit className="w-4 h-4 mr-2 text-green-500" />
                        Targeted File Editing (1 Credit)
                    </h5>
                    <textarea
                        rows="2"
                        value={editInstructions}
                        onChange={(e) => setEditInstructions(e.target.value)}
                        placeholder="e.g., Change the main CTA button color to orange and update the text to 'Get Started Now'."
                        disabled={!selectedFile || isTargetingEdit || credits < 1}
                        className="w-full p-2 border border-gray-300 rounded-lg text-xs resize-none focus:ring-green-500 focus:border-green-500"
                    ></textarea>
                    <button
                        onClick={handleTargetedEdit}
                        disabled={!selectedFile || isTargetingEdit || credits < 1 || !editInstructions.trim()}
                        className="w-full mt-2 flex items-center justify-center py-2 px-3 rounded-lg text-xs font-semibold text-white bg-green-500 hover:bg-green-600 transition duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
                    >
                        {isTargetingEdit ? <Loader2 className="animate-spin h-4 w-4 mr-2" /> : <Edit className="h-4 w-4 mr-2" />}
                        Apply Edit to {selectedFile?.filename || 'File'}
                    </button>
                </div>

                {message && (
                    <div className={`mt-3 p-2 text-xs rounded-lg font-medium ${message.includes('success') ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'} transition-opacity duration-300`}>
                        {message}
                    </div>
                )}

                {seoResults && (
                    <div className="mt-3 p-3 bg-white rounded-lg border border-amber-300 text-sm">
                        <h5 className="font-bold text-amber-700 mb-2">SEO & Marketing Suggestions:</h5>
                        <ul className="space-y-1 text-gray-700">
                            <li><strong className="font-semibold">Title:</strong> {seoResults.title}</li>
                            <li><strong className="font-semibold">Description:</strong> {seoResults.description}</li>
                            <li><strong className="font-semibold">Keywords:</strong> {seoResults.keywords}</li>
                            <li><strong className="font-semibold">Headline:</strong> {seoResults.marketingHeadline}</li>
                            <li><strong className="font-semibold">Call to Action:</strong> {seoResults.callToAction}</li>
                        </ul>
                    </div>
                )}
            </div>

            {/* Code Editor */}
            <pre className="flex-grow p-4 text-xs overflow-auto bg-gray-800 text-green-300">
                {selectedFile ? (
                    <div className="relative">
                        <div className="absolute top-0 right-0 p-2">
                            <button
                                onClick={handleCopy}
                                className="px-3 py-1 text-xs font-medium text-white bg-blue-500 rounded-md hover:bg-blue-600 transition"
                            >
                                Copy
                                </button>
                        </div>
                        {/* Highlight.js will automatically find this code block based on language-xxx class */}
                        <code className={`language-${selectedFile.language} whitespace-pre-wrap`}>
                            {codeContent}
                        </code>
                    </div>
                ) : (
                    <div className="text-gray-400">Select a file from the list above to view its content.</div>
                )}
            </pre>
        </div>
    );
};


/**
 * Code Panel Controls (old version, now primarily used for chat toggle)
 */
const CodePanelControls = ({ 
    generatedFiles, 
    isChatOpen,
    setIsChatOpen
}) => {

    return (
        <div className="p-4 bg-gray-50 border-t border-gray-200 flex justify-end">
             <button
                onClick={() => setIsChatOpen(prev => !prev)}
                disabled={generatedFiles.length === 0}
                className={`flex items-center justify-center py-2 px-4 rounded-lg text-sm font-semibold transition duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-md ${
                    isChatOpen 
                        ? 'text-white bg-red-500 hover:bg-red-600' 
                        : 'text-white bg-indigo-500 hover:bg-indigo-600'
                }`}
            >
                <MessageSquare className="h-4 w-4 mr-2" />
                {isChatOpen ? 'Close Genie' : 'Ask Code Genie (0 Credit)'}
            </button>
        </div>
    );
};

/**
 * Interactive Chatbot for Code Q&A
 */
const CodeChatComponent = ({ generatedFiles, codeChatHistory, setCodeChatHistory }) => {
    const [userMessage, setUserMessage] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const chatEndRef = useRef(null);

    const handleSendMessage = async (e) => {
        e.preventDefault();
        if (!userMessage.trim() || isLoading) return;

        const newUserMessage = userMessage.trim();
        setUserMessage('');
        setIsLoading(true);

        // 1. Add user message to history
        const newHistory = [...codeChatHistory, { role: 'user', text: newUserMessage }];
        setCodeChatHistory(newHistory);
        
        // 2. Call API
        try {
            const botResponse = await callCodeChatApi(newUserMessage, generatedFiles);

            // 3. Add bot response to history
            setCodeChatHistory(h => [...h, { role: 'model', text: botResponse }]);

        } catch (error) {
            console.error("Chat error:", error);
            setCodeChatHistory(h => [...h, { role: 'model', text: `Sorry, an error occurred: ${error.message}` }]);
        } finally {
            setIsLoading(false);
        }
    };

    // Scroll to bottom on history update
    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [codeChatHistory]);
    
    // Initial message from the Code Genie when the chat is opened
    useEffect(() => {
        if (codeChatHistory.length === 0) {
            setCodeChatHistory([{
                role: 'model',
                text: "Hello! I am the **Code Genie**. I have analyzed your generated project files. Ask me anything about this code, how it works, or how to deploy it!"
            }]);
        }
    }, []);


    return (
        <div className="flex flex-col h-full bg-white">
            <div className="flex-grow p-4 space-y-4 overflow-y-auto bg-gray-50">
                {codeChatHistory.map((msg, index) => (
                    <div key={index} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                        <div 
                            className={`max-w-[80%] p-3 rounded-xl shadow-md ${
                                msg.role === 'user' 
                                ? 'bg-indigo-500 text-white rounded-br-none' 
                                : 'bg-white text-gray-800 rounded-tl-none border border-gray-200'
                            }`}
                        >
                            <p className="whitespace-pre-wrap text-sm" dangerouslySetInnerHTML={{ __html: msg.text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>') }}></p>
                        </div>
                    </div>
                ))}
                <div ref={chatEndRef} />
            </div>

            <form onSubmit={handleSendMessage} className="flex-shrink-0 p-4 bg-white border-t border-gray-200">
                <div className="relative">
                    <input
                        type="text"
                        value={userMessage}
                        onChange={(e) => setUserMessage(e.target.value)}
                        placeholder={isLoading ? "Genie is thinking..." : "Ask the Code Genie a question about your files..."}
                        disabled={isLoading || generatedFiles.length === 0}
                        className="w-full pr-12 py-3 pl-4 border border-gray-300 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 transition duration-150 text-sm disabled:bg-gray-100"
                    />
                    <button
                        type="submit"
                        disabled={!userMessage.trim() || isLoading || generatedFiles.length === 0}
                        className="absolute right-2 top-1/2 transform -translate-y-1/2 p-2 rounded-full bg-indigo-600 text-white hover:bg-indigo-700 transition duration-150 disabled:bg-gray-400"
                    >
                        {isLoading ? (
                            <Loader2 className="animate-spin h-5 w-5" />
                        ) : (
                            <ChevronRight className="h-5 w-5" /> 
                        )}
                    </button>
                </div>
                {generatedFiles.length === 0 && (
                     <p className="text-xs text-red-500 mt-2">Generate a project first to use the Code Genie.</p>
                )}
            </form>
        </div>
    );
};

/**
 * Core Builder Interface Component
 */
const BuilderComponent = ({ credits, useCredit, currentPrompt, setCurrentPrompt, setGeneratedFiles, saveProject, userId }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    
    // Use the progress tracker hook
    const { progress, statusText } = useProgressTracker(isLoading);

    const handleGenerate = async () => {
        if (credits < 1) {
            setError("Out of credits! Purchase more or wait for daily reset.");
            return;
        }

        setError('');
        setIsLoading(true);
        setGeneratedFiles([]); // Clear previous files

        const creditUsed = await useCredit(1);

        if (!creditUsed) {
            setIsLoading(false);
            setError("Credit deduction failed (Check console for Firestore transaction error).");
            return;
        }

        try {
            // callGeminiApi returns the array of file objects
            const files = await callGeminiApi(currentPrompt); 
            setGeneratedFiles(files);
            
            // --- Save project to Firestore ---
            saveProject(currentPrompt, files);

        } catch (err) {
            console.error("Generation error:", err);
            setError("AI generation failed due to an API error. Check console for details.");
            setGeneratedFiles([]);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="flex flex-col space-y-6">
            {/* Credit Box - Highly Visible (ENHANCEMENT: Clarity on Daily Reset) */}
            <div className="p-5 rounded-xl shadow-2xl bg-gradient-to-br from-indigo-600 to-purple-700 text-white transform hover:scale-[1.02] transition duration-300 border-b-4 border-purple-900">
                <div className="flex justify-between items-center mb-1">
                    <h3 className="text-sm font-semibold flex items-center opacity-90">
                        <CreditCard className="w-4 h-4 mr-2" />
                        Generation Credits
                    </h3>
                    <button className="flex items-center text-xs font-semibold text-white/90 hover:text-white transition duration-150">
                        <PlusCircle className="w-3 h-3 mr-1" />
                        Buy More (Mock)
                    </button>
                </div>
                <p className="text-4xl font-extrabold">{credits}</p>
                <p className="text-xs mt-2 opacity-80 flex items-center">
                    <Clock className="w-3 h-3 mr-1" />
                    Refreshes daily up to {DAILY_FREE_CREDITS} credits.
                </p>
            </div>

            {/* Prompt Input */}
            <div className="bg-white p-5 rounded-xl shadow-lg border border-gray-100">
                <label htmlFor="prompt" className="block text-lg font-bold text-gray-800 mb-3 flex items-center">
                    <MessageSquare className="w-5 h-5 mr-2 text-indigo-500" />
                    Full-Stack Agent Prompt
                </label>
                <textarea
                    id="prompt"
                    rows="6"
                    value={currentPrompt}
                    onChange={(e) => setCurrentPrompt(e.target.value)}
                    className="w-full p-3 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500 text-sm resize-none shadow-inner"
                    placeholder="Describe the website, including desired backend language (Python, Ruby, Node.js) and functionality."
                ></textarea>
            </div>

            {/* Progress Bar */}
            {isLoading && (
                <div className="p-4 bg-white rounded-xl shadow-lg border border-indigo-200">
                    <div className="flex justify-between mb-1 text-sm font-medium text-indigo-700">
                        <span className="truncate">{statusText}</span>
                        <span>{progress}%</span>
                    </div>
                    <div className="w-full bg-indigo-200 rounded-full h-2.5">
                        <div 
                            className="bg-indigo-600 h-2.5 rounded-full transition-all duration-300 ease-out" 
                            style={{ width: `${progress}%` }}
                        ></div>
                    </div>
                </div>
            )}
            
            {/* Generate Button - Highly Styled */}
            <button
                onClick={handleGenerate}
                disabled={isLoading || credits < 1}
                className="w-full flex items-center justify-center py-4 px-4 rounded-xl shadow-xl text-lg font-extrabold text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-4 focus:ring-green-300 transition duration-300 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-[1.015] active:scale-[0.99]"
            >
                {isLoading ? <RefreshCw className="animate-spin mr-3 h-6 w-6" /> : <Server className="w-6 h-6 mr-3" />}
                {isLoading ? 'Architecting Project...' : credits < 1 ? 'Out of Credits' : `Generate Full-Stack Project (1 Credit)`}
            </button>

            {error && (
                <div className={`p-3 text-sm rounded-lg font-medium bg-red-100 text-red-700`}>
                    {error}
                </div>
            )}
            <p className="text-xs text-gray-500 text-center font-mono">
                User ID: {userId || 'N/A'}
            </p>
        </div>
    );
};

/**
 * New Component for displaying Project History
 */
const ProjectHistory = ({ projectHistory, onProjectSelect, selectedProject }) => {
    return (
        <div className="bg-white p-6 rounded-xl shadow-xl border border-gray-100 flex flex-col h-[350px]">
            <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center pb-2 border-b">
                <History className="w-5 h-5 mr-2 text-indigo-500" />
                Project History 
                <span className="ml-2 text-sm font-medium text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">{projectHistory.length}</span>
            </h2>
            <div className="space-y-2 overflow-y-auto pr-2">
                {projectHistory.length === 0 ? (
                    <div className="text-center py-6 text-gray-500">
                        <Clock className="w-6 h-6 mx-auto mb-2" />
                        <p className="text-sm">No projects saved yet.</p>
                    </div>
                ) : (
                    projectHistory.map((project) => (
                        <div
                            key={project.id}
                            onClick={() => onProjectSelect(project)}
                            className={`p-3 border rounded-lg cursor-pointer transition duration-150 flex justify-between items-center group ${selectedProject?.id === project.id ? 'bg-indigo-50 border-indigo-400 shadow-inner' : 'bg-white border-gray-200 hover:bg-gray-50 hover:border-indigo-200'}`}
                        >
                            <div className="text-sm overflow-hidden pr-2">
                                <p className="font-semibold text-gray-800 line-clamp-2 leading-snug">
                                    {project.prompt.substring(0, 80)}{project.prompt.length > 80 ? '...' : ''}
                                </p>
                                <p className="text-xs text-gray-500 mt-1 flex items-center">
                                    <FileText className="w-3 h-3 mr-1" /> {project.files.length} files 
                                    <span className="mx-2">•</span> 
                                    {project.createdAt ? new Date(project.createdAt.seconds * 1000).toLocaleDateString() : 'N/A'}
                                </p>
                            </div>
                            <ChevronRight className={`w-4 h-4 ml-2 flex-shrink-0 ${selectedProject?.id === project.id ? 'text-indigo-600' : 'text-gray-400 group-hover:text-indigo-500'}`} />
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}

/**
 * Dashboard Page (Post-Login)
 */
const Dashboard = ({ authProps }) => {
    const { credits, useCredit, userId, projectHistory, saveProject } = authProps;
    const [currentPrompt, setCurrentPrompt] = useState('A sleek, dark-mode portfolio with a contact form and a Python backend serverless function for sending emails.');
    const [generatedFiles, setGeneratedFiles] = useState([]); // Array of { filename, language, content }
    const [selectedFile, setSelectedFile] = useState(null); // The currently viewed file object
    const [selectedProject, setSelectedProject] = useState(null); // The project selected from history
    const [view, setView] = useState('builder'); // 'builder', 'code'
    const [copyMessage, setCopyMessage] = useState(''); // State for copy feedback
    const [isChatOpen, setIsChatOpen] = useState(false); // NEW: State for Code Genie Chat visibility
    const [codeChatHistory, setCodeChatHistory] = useState([]); // NEW: State for Code Genie Chat history

    // Find the frontend file to display in the live preview
    const frontendFile = generatedFiles.find(f => f.filename.endsWith('index.html') || f.filename.endsWith('.htm'));
    const codeContent = selectedFile ? selectedFile.content : '';

    // --- SYNTAX HIGHLIGHTING IMPLEMENTATION ---
    useEffect(() => {
        // Load highlight.js CSS
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/styles/github-dark.min.css';
        document.head.appendChild(link);

        // Load highlight.js JS
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js';
        script.onload = () => {
            if (window.hljs) window.hljs.highlightAll();
        };
        document.head.appendChild(script);

        return () => {
            document.head.removeChild(link);
            document.head.removeChild(script);
        };
    }, []);

    // Effect to run highlighting when code view or file changes
    useEffect(() => {
        if (view === 'code' && selectedFile && window.hljs) {
            setTimeout(() => {
                window.hljs.highlightAll();
            }, 50); 
        }
    }, [view, selectedFile]);


    const handleCodeView = () => {
        if (generatedFiles.length > 0) {
            setView('code');
        }
    }

    const handleBuilderView = () => setView('builder');
    
    // Set default selected file to the index.html or the first file upon generation/load
    useEffect(() => {
        if (generatedFiles.length > 0) {
            setSelectedFile(frontendFile || generatedFiles[0]);
        }
        // If files are cleared (e.g., generating new project), clear selected file
        if (generatedFiles.length === 0) {
            setSelectedFile(null);
            setSelectedProject(null);
        }
    }, [generatedFiles, frontendFile]);

    // Update selectedFile when generatedFiles changes but try to keep the currently selected file path
    useEffect(() => {
        if (generatedFiles.length > 0 && selectedFile) {
            const updatedFile = generatedFiles.find(f => f.filename === selectedFile.filename);
            if (updatedFile) {
                setSelectedFile(updatedFile);
            }
        } else if (generatedFiles.length > 0 && !selectedFile) {
            setSelectedFile(frontendFile || generatedFiles[0]);
        }
    }, [generatedFiles]);


    // Handler for selecting a project from history
    const handleProjectSelect = (project) => {
        setGeneratedFiles(project.files);
        setCurrentPrompt(project.prompt);
        setSelectedProject(project);
        // Set the default file for the loaded project
        const newFrontendFile = project.files.find(f => f.filename.endsWith('index.html')) || project.files[0];
        setSelectedFile(newFrontendFile);
        // Switch to code view to show the loaded files immediately
        setView('code');
        setIsChatOpen(false); // Close chat if switching from builder/history load
        setCodeChatHistory([]); // Reset chat history for the new project context
    };

    const handleCopy = () => {
        if (!selectedFile) return;
        
        const tempElement = document.createElement('textarea');
        tempElement.value = selectedFile.content; // Copy content of the selected file
        document.body.appendChild(tempElement);
        tempElement.select();
        
        try {
            document.execCommand('copy');
            setCopyMessage(`Content of ${selectedFile.filename} copied to clipboard!`);
        } catch (e) {
            setCopyMessage('Failed to copy. Please select the text manually.');
        }
        document.body.removeChild(tempElement);
        
        setTimeout(() => setCopyMessage(''), 3000);
    };


    return (
        <div className="flex flex-col lg:flex-row h-full w-full max-w-7xl mx-auto py-8 px-4">
            
            {/* Left Panel: Builder Controls, History, and Drilly Agent */}
            <div className="lg:w-1/3 w-full space-y-6 lg:mr-6 mb-6 lg:mb-0 flex flex-col">
                <BuilderComponent 
                    credits={credits} 
                    useCredit={useCredit} 
                    currentPrompt={currentPrompt} 
                    setCurrentPrompt={setCurrentPrompt}
                    setGeneratedFiles={setGeneratedFiles}
                    saveProject={saveProject} // Pass save function
                    userId={userId}
                />
                <ProjectHistory
                    projectHistory={projectHistory}
                    onProjectSelect={handleProjectSelect}
                    selectedProject={selectedProject}
                />
                <DrillyAgent 
                    currentPrompt={currentPrompt} 
                    generatedFiles={generatedFiles} 
                />
            </div>

            {/* Right Panel: Preview and Code Output */}
            <div className="lg:w-2/3 w-full flex flex-col min-h-[700px] lg:min-h-full bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden">
                {/* Tabs */}
                <div className="flex-shrink-0 flex space-x-2 p-3 bg-gray-50 border-b border-gray-200">
                    <button 
                        onClick={handleBuilderView}
                        disabled={!frontendFile}
                        className={`flex-1 text-center py-2 text-sm font-semibold rounded-lg transition duration-150 ${view === 'builder' ? 'text-white bg-indigo-600 shadow-md' : 'text-gray-600 hover:bg-gray-200 disabled:opacity-50'}`}
                    >
                        <Layout className="w-4 h-4 inline mr-2" />
                        Live Preview (index.html)
                    </button>
                    <button
                        onClick={handleCodeView}
                        disabled={generatedFiles.length === 0}
                        className={`flex-1 text-center py-2 text-sm font-semibold rounded-lg transition duration-150 ${view === 'code' ? 'text-white bg-indigo-600 shadow-md' : 'text-gray-600 hover:bg-gray-200 disabled:opacity-50'}`}
                    >
                        <Code className="w-4 h-4 inline mr-2" />
                        Project Source Code
                    </button>
                </div>

                {/* Content Area */}
                <div className="flex-grow relative overflow-y-auto p-0 m-0">
                    {generatedFiles.length > 0 ? (
                        view === 'builder' ? (
                            <div className="h-full w-full">
                                {/* Setting srcDoc directly on the iframe */}
                                <iframe
                                    id="website-preview"
                                    title="AI Website Preview"
                                    srcDoc={frontendFile ? frontendFile.content : ''}
                                    sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" 
                                    className="w-full h-full border-none"
                                ></iframe>
                                <div className="absolute bottom-4 right-4 flex flex-col items-end">
                                    {copyMessage && (
                                        <div className="mb-2 px-3 py-1 text-sm rounded-lg bg-blue-100 text-blue-700 font-medium shadow-md">
                                            {copyMessage}
                                        </div>
                                    )}
                                    <button
                                        onClick={handleCopy}
                                        disabled={!frontendFile}
                                        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg shadow-lg hover:bg-blue-700 transition duration-150 transform hover:scale-[1.03]"
                                    >
                                        Copy Selected File
                                    </button>
                                </div>
                            </div>
                        ) : ( // view === 'code'
                            <div className="flex flex-col h-full">
                                
                                {isChatOpen ? (
                                    <CodeChatComponent 
                                        generatedFiles={generatedFiles} 
                                        codeChatHistory={codeChatHistory} 
                                        setCodeChatHistory={setCodeChatHistory}
                                    />
                                ) : (
                                    // NEW: Targeted Code Editor component handles file tabs, utilities, and the code view
                                    <TargetedCodeEditor 
                                        selectedFile={selectedFile}
                                        generatedFiles={generatedFiles}
                                        setGeneratedFiles={setGeneratedFiles}
                                        useCredit={useCredit}
                                        credits={credits}
                                        saveProject={saveProject}
                                        currentPrompt={currentPrompt}
                                        handleCopy={handleCopy}
                                    />
                                )}
                                {/* Code Chat Toggle (always visible in code view) */}
                                <CodePanelControls
                                    generatedFiles={generatedFiles}
                                    isChatOpen={isChatOpen}
                                    setIsChatOpen={setIsChatOpen}
                                />
                            </div>
                        )
                    ) : (
                        <div className="flex flex-col items-center justify-center h-full text-gray-500 p-8 text-center">
                            <Layout className="w-12 h-12 mb-4 text-gray-400" />
                            <p className="text-lg font-medium">Generate your first full-stack project.</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};


/**
 * Main Application Component (Router)
 */
const App = () => {
    // Replaced useSupabaseAuth with useAuthAndData
    const authProps = useAuthAndData(); 
    const { user, loading, handleLogout, handleLogin, handleSignUp, isAuthReady } = authProps;
    
    // State to manage navigation: 'home', 'login', 'signup', 'dashboard'
    const [view, setView] = useState('home'); 

    // Handle initial loading and authenticated redirects
    useEffect(() => {
        if (isAuthReady) {
            if (user) {
                setView('dashboard');
            } else if (view === 'dashboard') {
                setView('home');
            }
        }
    }, [isAuthReady, user, view]);

    // Handle view change after successful login/signup
    useEffect(() => {
        if (user && isAuthReady) {
            setView('dashboard');
        }
    }, [user, isAuthReady]);


    const renderContent = useMemo(() => {
        if (loading) {
            return (
                <div className="flex items-center justify-center min-h-[calc(100vh-64px)]">
                    <div className="flex flex-col items-center">
                        <Loader2 className="animate-spin h-10 w-10 text-indigo-500 mb-3" />
                        <p className="text-gray-600">Connecting to Firebase...</p>
                    </div>
                </div>
            );
        }

        switch (view) {
            case 'login':
                return <AuthComponent type="login" onLogin={handleLogin} setView={setView} />;
            case 'signup':
                return <AuthComponent type="signup" onSignup={handleSignUp} setView={setView} />;
            case 'dashboard':
                return <Dashboard authProps={authProps} />;
            case 'home':
            default:
                return <LandingPage setView={setView} />;
        }
    }, [view, loading, authProps, handleLogin, handleSignUp]);


    return (
        <div className="min-h-screen font-sans flex flex-col relative overflow-hidden">
            {/* Mesh Gradient Background Effect */}
            <style>{`
                /* Keyframes for smooth color movement */
                @keyframes gradient-mesh {
                    0% { background-position: 0% 50%; }
                    50% { background-position: 100% 50%; }
                    100% { background-position: 0% 50%; }
                }

                /* Container for the background element */
                .gradient-bg {
                    position: fixed;
                    top: 0;
                    left: 0;
                    width: 100%;
                    height: 100%;
                    z-index: -1;
                    /* Subtle blue/purple/grey tones */
                    background: linear-gradient(-45deg, #e0e7ff, #ede9fe, #f0f4f8, #fafafa); 
                    background-size: 400% 400%;
                    animation: gradient-mesh 15s ease infinite;
                }
            `}</style>
            <div className="gradient-bg"></div>
            
            {/* Header (z-10 to stay above background) */}
            <header className="flex-shrink-0 bg-white shadow-md relative z-10">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex justify-between items-center">
                    <div className="flex items-center space-x-2 cursor-pointer" onClick={() => setView('home')}>
                        <Home className="w-6 h-6 text-indigo-600" />
                        <h1 className="text-xl font-bold text-gray-900">AI Full-Stack Builder</h1>
                    </div>

                    <nav className="flex items-center space-x-3">
                        {user ? (
                            <>
                                <button
                                    onClick={() => setView('dashboard')}
                                    className={`flex items-center px-3 py-1.5 text-sm font-medium rounded-lg transition duration-150 ${view === 'dashboard' ? 'text-white bg-indigo-600 shadow-md' : 'text-gray-600 hover:bg-gray-100'}`}
                                >
                                    <Layout className="w-4 h-4 mr-1" />
                                    Dashboard
                                </button>
                                <button
                                    onClick={handleLogout}
                                    className="flex items-center px-3 py-1.5 text-sm font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition duration-150"
                                >
                                    <LogOut className="w-4 h-4 mr-1" />
                                    Logout
                                </button>
                            </>
                        ) : (
                            <>
                                <button
                                    onClick={() => setView('login')}
                                    className={`flex items-center px-3 py-1.5 text-sm font-medium rounded-lg transition duration-150 ${view === 'login' ? 'text-indigo-700 bg-indigo-100' : 'text-gray-600 hover:bg-gray-100'}`}
                                >
                                    <LogIn className="w-4 h-4 mr-1" />
                                    Login
                                </button>
                                <button
                                    onClick={() => setView('signup')}
                                    className={`flex items-center px-3 py-1.5 text-sm font-medium rounded-lg transition duration-150 ${view === 'signup' ? 'text-indigo-700 bg-indigo-100' : 'text-gray-600 hover:bg-gray-100'}`}
                                >
                                    <UserPlus className="w-4 h-4 mr-1" />
                                    Sign Up
                                </button>
                            </>
                        )}
                    </nav>
                </div>
            </header>

            {/* Main Content Area */}
            <main className="flex-grow flex justify-center items-start relative z-0">
                <div className={`w-full ${view !== 'dashboard' ? 'max-w-xl flex items-center justify-center' : ''}`}>
                    {renderContent}
                </div>
            </main>
        </div>
    );
};

// Default export for the main component
export default App;
