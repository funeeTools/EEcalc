import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Gear trains — how this calculator works',
    lead:
      'A gear train trades speed for torque. This page multiplies the tooth ratios of up to four stages (external gears, a pinion in a ring gear, or a belt), follows the direction of rotation through every mesh and idler, and takes the mesh losses off the torque. It also refers the load inertia to the motor and gives the ratio that accelerates the load fastest, and it can size the last gear, in whole teeth, for a target output speed.',
  },
  sections: [
    {
      title: 'Ratio, speed and torque',
      html: `<p>Two gears in mesh have the same pitch-line speed, so their speeds are in inverse proportion to their tooth counts. For one stage with $z_1$ teeth on the driver and $z_2$ on the driven gear, and for a train of stages:</p>
$$i_k = \\frac{z_{2,k}}{z_{1,k}},\\qquad i = \\prod_k i_k,\\qquad n_{out} = \\frac{n_{in}}{i}$$
<p>In a compound train the driven gear of one stage and the driver of the next are fixed to the same shaft, so their speeds are equal and the stage ratios multiply. A ratio above 1 reduces the speed; below 1 it steps it up.</p>
<p>Power is conserved apart from the losses. With an efficiency $\\eta_m$ per mesh and $m_k$ meshes in stage $k$:</p>
$$T_{out} = \\eta\\, i\\, T_{in},\\qquad \\eta = \\prod_k \\eta_{m,k}^{\\,m_k},\\qquad P_{out} = \\eta\\, P_{in}$$
<p>The efficiency only applies with power flowing from the motor to the load. When the load drives the motor back (braking, an overhauling load) the losses work the other way; a worm gear may then not drive back at all.</p>`,
    },
    {
      title: 'Direction of rotation',
      html: `<p>Two external gears turn in opposite directions. An <em>idler</em> placed between them reverses the direction once more but does not change the ratio, because its own tooth count cancels: $\\frac{z_i}{z_1}\\cdot\\frac{z_2}{z_i} = \\frac{z_2}{z_1}$. Each idler still adds one mesh loss. A pinion running inside a ring gear (internal mesh) turns the same way as the ring, and so do two pulleys on an open belt or chain. Either gear of an internal pair may drive: a pinion driving its ring reduces the speed, a ring driving its pinion steps it up (the ring always has more teeth; as a typical guideline about ten more, to keep the tips clear). The output turns the same way as the input when the total number of reversals is even.</p>`,
    },
    {
      title: 'Reflected inertia and the optimum ratio',
      html: `<p>A load inertia $J_L$ behind a reduction $i$ looks to the motor like an inertia $J_L/i^2$. To accelerate the load at $\\alpha_L$ the motor must turn at $i\\,\\alpha_L$, and with the gearbox efficiency in the driving direction the motor torque is</p>
$$T_M = J_M\\, i\\, \\alpha_L + \\frac{J_L\\,\\alpha_L}{\\eta\\, i}\\qquad\\Rightarrow\\qquad \\alpha_L = \\frac{T_M}{J_M\\, i + J_L/(\\eta\\, i)}$$
<p>This is largest when the two terms are equal, which gives the classic result for a pure inertia load:</p>
$$i_{opt} = \\sqrt{\\frac{J_L}{J_M}}\\quad(\\eta = 1),\\qquad i_{opt,\\eta} = \\sqrt{\\frac{J_L}{\\eta\\, J_M}}$$
<p>At the optimum the reflected load inertia equals the motor inertia (inertia matching). The curve is flat around its peak: a ratio within a factor of two of $i_{opt}$ still gives 80 % of the best acceleration. A load torque, a speed limit of the motor or the gear inertias move the practical optimum, usually to a lower ratio. The acceleration figures use the input torque $T_{in}$ and no load torque.</p>`,
    },
    {
      title: 'How solve-for works on this page',
      html: `<ul>
<li><strong>Output (default)</strong>: speed and torque at the output from the motor and the gears.</li>
<li><strong>Input</strong>: the motor speed $n_{in} = i\\,n_{out}$ and torque $T_{in} = T_{out}/(\\eta\\, i)$ for a wanted output speed and torque.</li>
<li><strong>Last driven gear</strong>: the ratio the last stage needs, $z_2 = z_1\\,n_{in}/(n_{out}\\prod_{k<K} i_k)$, rounded to the nearest whole tooth. The page then shows the speed those whole teeth really give, and warns when it is more than 1 % from the target.</li>
</ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Undercut.</strong> A 20° full-depth involute pinion cut by a rack is undercut below $z = 2/\\sin^2 20° \\approx 17$ teeth, which weakens the root. Smaller pinions are made with a positive profile shift; the page warns below 17 teeth.</li>
<li><strong>Hunting teeth.</strong> When the tooth counts of a pair share no common factor, every tooth meets every other tooth in turn, which spreads wear. 18:72 (factor 18) does not hunt; 19:72 does.</li>
<li><strong>Belts.</strong> For a toothed belt or a chain enter the pulley or sprocket teeth. For a flat or V-belt enter the two pitch diameters as whole numbers in one unit (2.5 in : 7.5 in as 25 : 75): only their ratio counts, and belt slip (often 1–2 %) is not modelled. For a lead screw or a belt-driven linear axis see the stepper motor page, which converts rotation to travel.</li>
<li><strong>Not covered.</strong> Planetary (epicyclic) sets, worm and bevel stages, backlash, shaft stiffness and the inertia of the gears themselves.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>R. G. Budynas, J. K. Nisbett, <em>Shigley’s Mechanical Engineering Design</em>, 10th ed., McGraw-Hill, 2015, ch. 13 (gear trains, train value, idlers, interference and minimum teeth).</li>
<li>A. Hughes, B. Drury, <em>Electric Motors and Drives: Fundamentals, Types and Applications</em>, 4th ed., Newnes, 2013, ch. 1 (transmissions and the optimum gear ratio for an inertia load).</li>
<li>ISO 53:1998, <em>Cylindrical gears for general and heavy engineering — Standard basic rack tooth profile</em> (20° pressure angle, addendum = 1 module).</li>
</ul>`,
    },
  ],
};
