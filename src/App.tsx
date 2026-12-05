import React, { useState } from 'react';
import { WormholeTab } from './components/WormholeTab';

// Gravitational wormhole ray deflection adapted from Kirill Osipov ("Zabidon"),
// original Shadertoy design 4dccRr ("Working wormhole").
export default function App() {
  const [wormholeUiVisible, setWormholeUiVisible] = useState(true);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#030712] flex flex-col font-sans select-none">
      {/* Main Viewport */}
      <main className="w-full h-full relative">
        <WormholeTab
          uiVisible={wormholeUiVisible}
          onToggleUi={() => setWormholeUiVisible((prev) => !prev)}
        />
      </main>
    </div>
  );
}
