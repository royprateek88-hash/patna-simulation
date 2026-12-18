// Act 1, Part 1 · Naya Shehar — this is one segment of the larger story, not a complete chapter.
// Contract: docs/story/chapter-1.md. Every scene's setup/end leaves state consistent when skipped or resumed.
import { StorySkip } from './actors.js';

// These movements run alongside dialogue and can be cancelled by a scene change.
function handleSceneCancellation(error) {
  if (!(error instanceof StorySkip)) throw error;
}
const offsetFrom = (p, right, up, forward) => {
  const c = Math.cos(p.yaw ?? 0), s = Math.sin(p.yaw ?? 0);
  return [p.x + right * c + forward * s, (p.y ?? 0) + up, p.z - right * s + forward * c];
};

function mountLuggage(raghu) {
  raghu.attach('suitcase', 'RightHand', { mount: 'roll' });
  raghu.attach('duffel', 'Spine2', { mount: 'shoulder' });
}

export default {
  id: 'arrival',
  title: 'Naya Shehar',
  act: 'Act 1',
  scenes: [
    // -------------------------------------------------------------------------
    // Scene 1 — Train (moving LHB coach, Raghu at the window)
    // -------------------------------------------------------------------------
    {
      id: 'train',
      set: 'trainCoach',
      hour: 7.05,
      weather: 'clear',
      grade: 'dawn',
      cast: ['raghu'],
      skippable: true,
      fadeIn: true,
      setup(ctx) {
        ctx.set?.run?.(ctx.places.trainApproach, { speed: 16, loop: true, start: 60 });
        ctx.prefetch([ctx.places.trainApproach.path[2]]);
        const raghu = ctx.actor('raghu');
        raghu.seat(ctx.set, 'windowSeat', { clip: 'sitIdle' });
        raghu.lookAt('windowOut');
        if (ctx.set?.mount) {
          const duffel = ctx.prop('duffel');
          ctx.set.mount(duffel, 'rackAbove');
          ctx.set._storyDuffel = duffel;
        }
      },
      async run(ctx) {
        const raghu = ctx.actor('raghu');
        ctx.ambience('trainCabin', true, { gain: 0.72, fade: 1.2 });
        ctx.cue('trainHorn', { gain: 0.55, pan: -0.3 });

        // Establishing shot outside the barred window looking in as the train rolls through morning mist
        await ctx.parallel(
          ctx.shot({
            anchor: 'set',
            pose: ['camOutside', [-3.4, 2.35, 1.4]],
            look: raghu,
            aim: [0, 1.08, 0],
            lens: 42,
            duration: 4.0,
            ease: 'inOut',
            shake: 0.45,
          }),
          ctx.title({ kicker: 'ACT 1', text: 'Naya Shehar', sub: 'Subah 7:05 · Purab Express', hindi: 'अध्याय १ · नया शहर', duration: 3.4 }),
        );

        // Medium shot across the bay: Raghu watching the countryside slip past
        await ctx.shot({
          anchor: 'set',
          pose: ['camWindow', [0.05, 2.52, 1.68]],
          look: raghu,
          aim: [-0.08, 1.08, 0.05],
          lens: 36,
          toLens: 42,
          duration: 3.2,
          blend: 0.5,
          shake: 0.35,
        });
      },
      end(ctx) {
        ctx.set?._storyDuffel?.removeFromParent?.();
        const raghu = ctx.actor('raghu');
        if (ctx.set) raghu.seat(ctx.set, 'windowSeat', { clip: 'sitIdle' });
      },
    },

    // -------------------------------------------------------------------------
    // Scene 2 — Notification (phone chimes, OTS + insert shot)
    // -------------------------------------------------------------------------
    {
      id: 'notification',
      set: 'trainCoach',
      hour: 7.12,
      weather: 'clear',
      grade: 'dawn',
      cast: ['raghu'],
      skippable: true,
      setup(ctx) {
        ctx.set?.run?.(ctx.places.trainApproach, { speed: 15, loop: true, start: 180 });
        const raghu = ctx.actor('raghu');
        raghu.seat(ctx.set, 'windowSeat', { clip: 'sitIdle' });
        raghu.lookAt(null);
        const phone = raghu.attach('phone', 'RightHand');
        phone.userData?.notify?.({ from: '❤️', text: 'Patna pahunch gaye?', time: '7:12' });
      },
      async run(ctx) {
        const raghu = ctx.actor('raghu');
        ctx.ambience('trainCabin', true, { gain: 0.65, fade: 0.6 });
        ctx.cue('phoneChime', { gain: 0.9 });

        // Over-the-shoulder shot as Raghu lifts his phone
        await ctx.shot({
          anchor: 'set',
          pose: [-.34, 2.62, 1.46],
          look: raghu,
          aim: [0.05, .96, 0.16],
          lens: 35,
          dof: 0.95,
          duration: 2.2,
          blend: 0.4,
          shake: 0.25,
        });

        ctx.scene._phoneUI = ctx.phone({
          from: '❤️',
          text: 'Patna pahunch gaye?',
          time: '7:12',
          status: 'online',
          messages: [
            'Patna pahunch gaye?',
            'Apna dhyan rakhna... aur ghoomna kam, kaam zyada 😉',
          ],
        });
        await ctx.wait(1.6);
      },
      end(ctx) {
        ctx.scene._phoneUI?.close?.();
      },
    },

    // -------------------------------------------------------------------------
    // Scene 3 — Smile -> transition into flashback
    // -------------------------------------------------------------------------
    {
      id: 'smile',
      set: 'trainCoach',
      hour: 7.15,
      weather: 'clear',
      grade: 'dawn',
      cast: ['raghu'],
      skippable: true,
      setup(ctx) {
        ctx.set?.run?.(ctx.places.trainApproach, { speed: 14, loop: true, start: 260 });
        const raghu = ctx.actor('raghu');
        raghu.seat(ctx.set, 'windowSeat', { clip: 'sitIdle' });
        if (!raghu.props.has('phone')) raghu.attach('phone', 'RightHand');
      },
      async run(ctx) {
        const raghu = ctx.actor('raghu');
        const prev = ctx.story.chapter.scenes[1]._phoneUI;
        const ph = prev || ctx.phone({
          from: '❤️',
          time: '7:12',
          status: 'online',
          messages: [
            'Patna pahunch gaye?',
            'Apna dhyan rakhna... aur ghoomna kam, kaam zyada 😉',
          ],
        });
        await ph.open();
        await ctx.wait(1.2);
        await ph.close();

        // Close-up on Raghu's half-smile as he gazes back out the window
        raghu.pose('lowerPhone').pose('warm', .9).lookAt('windowOut');
        raghu.play('sitIdle', { fade: 0.3 });
        await ctx.shot({
          anchor: 'set',
          pose: [[-0.32, 2.48, 1.46], [-0.43, 2.5, 1.35]],
          look: raghu,
          aim: [-0.02, 1.09, 0.04],
          lens: 48,
          dof: 1.0,
          duration: 2.8,
          blend: 0.5,
          shake: 0.2,
        });

        ctx.cue('memoryIn', { gain: 0.9 });
        ctx.music('flashback', true);
        await ctx.fade('white', 0.9);
      },
      end(ctx) {
        ctx.actor('raghu').pose('lowerPhone', 0).pose('warm', 0).detach('phone')?.userData.dispose?.();
        ctx.ambience('trainCabin', false, { fade: 0.5 });
      },
    },

    // -------------------------------------------------------------------------
    // Scene 4 — Flashback (memory grade: paanipuri date & fields; girl's face NEVER shown)
    // -------------------------------------------------------------------------
    {
      id: 'flashback',
      set: 'village',
      hour: 16.8,
      weather: 'clear',
      grade: 'memory',
      cast: ['raghu', 'girl', 'hawker'],
      skippable: true,
      fadeIn: false,
      setup(ctx) {
        ctx.ui.memory?.(true);
        ctx.audio.memory?.(true);
        const s = ctx.set.anchors;
        const hawker = ctx.actor('hawker', s.hawkerThela);
        hawker.play('interact');
        const raghu = ctx.actor('raghu', s.raghuThela);
        raghu.attach('paanipuriPlate', 'LeftHand');
        raghu.play('idle', { fade: 0 });
        const girl = ctx.actor('girl', s.girlThela);
        raghu.body.recipient = girl.body;
        raghu.lookAt(girl);
        girl.lookAt(raghu).pose('warm', .72).play('idle');
      },
      async run(ctx) {
        const s = ctx.set.anchors;
        const raghu = ctx.actor('raghu');
        const girl = ctx.actor('girl');
        ctx.ambience('village', true, { gain: 0.75, fade: 0.8 });
        ctx.music('flashback', true);

        // Beat A: Paanipuri date at the thela. Camera is behind girl's shoulder so her face is never seen.
        await ctx.parallel(
          ctx.fade('clear', 0.9),
          ctx.shot({
            pose: [s.camThela, s.camThelaTight],
            look: raghu,
            aim: [0, 1.35, .1],
            lens: 42,
            dof: 'follow',
            duration: 4.1,
            ease: 'inOut',
          }),
        );
        raghu.pose('warm', .8).lookAt(girl);
        await ctx.say('raghu', 'Ek aur teekha! Dekhte hain kaun pehle haar maanta hai.', { voice: 'ch1_s4_raghu_01' });
        girl.play('yes', { loop: false, then: 'idle' });
        await ctx.say('girl', 'Haan haan, bade hero bano... kal toh train mein hi bhaag rahe ho.', { name: '', voice: 'ch1_s4_girl_01' });

        // Beat B: Walking beside the golden mustard & wheat fields — filmed strictly from behind / cropped side
        raghu.lookAt(null);
        raghu.detach('paanipuriPlate')?.userData.dispose?.();
        girl.lookAt(null).pose('warm', .1);
        raghu.place(s.fieldWalkStart);
        girl.place(s.girlWalkStart);
        const walkBoth = ctx.parallel(
          raghu.moveTo([s.fieldWalkMid, s.fieldWalkEnd], { speed: 1.05, clip: 'stroll' }),
          girl.moveTo([s.girlWalkMid, s.girlWalkEnd], { speed: 1.05, clip: 'stroll' }),
          ctx.shot({
            // A timed dolly overtook the walkers mid-dialogue. Stay behind both shoulders.
            follow: raghu,
            offset: [-0.35, 1.56, -3.3],
            aim: [-0.3, 1.42, 0.4],
            lens: 50,
            dof: 'follow',
            duration: 6.2,
          }),
        ).catch(handleSceneCancellation);
        await ctx.wait(1.4);
        girl.lookAt(raghu).pose('frown', .38);
        await ctx.say('girl', 'Patna bada shehar hai, Raghu. Bhool mat jaana.', { name: '', voice: 'ch1_s4_girl_02' });
        girl.lookAt(null).pose('frown', 0);
        raghu.lookAt(girl);
        await ctx.say('raghu', 'Arre, Patna kya poora Bihar bhi humko badal nahi sakta. Jaldi milenge.', { voice: 'ch1_s4_raghu_02' });
        raghu.lookAt(null);
        await walkBoth;

        // Closing golden silhouette frame before snapping back to Patna Junction
        await ctx.shot({
          pose: [offsetFrom(s.fieldWalkEnd, -0.4, 1.38, -2.2)],
          look: [offsetFrom(s.fieldWalkEnd, -0.35, 1.45, 5.0)],
          lens: 60,
          duration: 1.8,
          blend: 0.4,
        });
        ctx.cue('memoryOut', { gain: 0.9 });
        ctx.music('off');
        await ctx.fade('white', 0.85);
      },
      end(ctx) {
        ctx.ui.memory?.(false);
        ctx.audio.memory?.(false);
        ctx.music('off');
        ctx.ambience('village', false, { fade: 0.4 });
        ctx.grade('day');
        ctx.actor('girl').lookAt(null).pose('warm', 0).pose('frown', 0);
        ctx.actor('raghu').pose('warm', 0).lookAt(null).detach('paanipuriPlate')?.userData.dispose?.();
        ctx.actors?.get?.('girl')?.hide?.();
      },
    },

    // -------------------------------------------------------------------------
    // Scene 5 — Patna Junction arrival, teen luggage help, goggle snatch & satellite reveal
    // -------------------------------------------------------------------------
    {
      id: 'arrival',
      set: 'trainCoach',
      hour: 7.45,
      weather: 'clear',
      grade: 'day',
      cast: ['raghu', 'teen', 'pickpocket', 'hawker'],
      skippable: true,
      fadeIn: false,
      setup(ctx) {
        const p = ctx.places;
        ctx.prefetch([p.platform.door, p.forecourt, p.snatchPoint]);
        ctx.set?.park?.(p.platform);
        const s = ctx.set?.anchors;
        const raghu = ctx.actor('raghu');
        raghu.detach('phone');
        raghu.lookAt(null);
        raghu.detach('paanipuriPlate')?.userData.dispose?.();
        if (s) raghu.place(s.vestibule);
        raghu.attach('suitcase', 'RightHand', { mount: 'lift' });
        raghu.attach('duffel', 'Spine2', { mount: 'shoulder' });

        if (s) {
          const teen = ctx.actor('teen', s.helper);
          teen.face(s.doorOut).catch(handleSceneCancellation);
          const hawker = ctx.actor('hawker', offsetFrom(s.doorOut, -4.5, 0, 1.2));
          hawker.play('walk');
        }
        const pp = ctx.actor('pickpocket', [p.snatchPoint.x - 10, p.snatchPoint.y, p.snatchPoint.z + 4]);
        pp.play('foldArms');
      },
      async run(ctx) {
        const p = ctx.places;
        const s = ctx.set.anchors;
        const raghu = ctx.actor('raghu');
        const teen = ctx.actor('teen');
        const hawker = ctx.actor('hawker');
        const pp = ctx.actor('pickpocket');

        ctx.cue('trainBrake', { gain: 0.7 });
        ctx.ambience('station', true, { gain: 0.85, fade: 0.8 });
        ctx.cue('paChime', { gain: 0.8 });
        ctx.cue('paAnnouncement', { gain: 0.7, at: 0.9 });

        // Hawker passes on platform while Raghu wrestles his heavy bags down the steps
        hawker.moveTo(offsetFrom(s.doorOut, 5.5, 0, 1.2), { speed: 1.0, clip: 'stroll' }).catch(() => {});
        await ctx.parallel(
          ctx.fade('clear', 0.8),
          ctx.shot({
            pose: [offsetFrom(s.doorOut, .05, 1.26, 2.12), offsetFrom(s.doorOut, .21, 1.26, 2.18)],
            look: raghu,
            aim: [0, .88, 0],
            lens: 19,
            duration: 3.4,
          }),
          (async () => {
            await raghu.moveTo([s.doorInside, s.doorStep, s.doorOut], { speed: 0.65, clip: 'carry' });
            ctx.cue('luggageThud', { gain: 0.85 });
          })(),
        );

        // Lower the case onto its casters as soon as both shoes are on the platform.
        const trolley = raghu.props.get('suitcase');
        if (trolley) trolley.userData.lifting = false;
        // Teen steps in to steady the suitcase
        await teen.moveTo(offsetFrom(s.doorOut, 0.65, 0, .55), { speed: 1.2, face: raghu });
        await teen.play('interact', { loop: false, hold: 0.8, then: 'idle' });
        raghu.lookAt(teen);
        await ctx.say('teen', 'Sambhaal ke bhaiya, bhaari lagta hai!', { voice: 'ch1_s5_teen_01' });

        // Raghu's internal thought + laugh, puts on goggles
        await ctx.say('raghu', 'Waah, aate hi mehmaan nawazi! Sahi hai.', { kind: 'think', voice: 'ch1_s5_raghu_01' });
        raghu.play('yes', { loop: false, fade: 0.2 });
        raghu.attach('goggles', 'Head');
        await ctx.say('raghu', 'Shukriya chhote! Chalta hoon.', { voice: 'ch1_s5_raghu_02' });

        raghu.lookAt(null);
        // Cut to forecourt arch: Raghu struts out in a great mood, goggles on
        await ctx.fade('black', 0.45);
        raghu.place(p.forecourt);
        await raghu.face(p.snatchPoint, { instant: true });
        pp.place([p.snatchPoint.x - 6.5, p.snatchPoint.y, p.snatchPoint.z + 3.2]);
        pp.face(p.snatchPoint).catch(handleSceneCancellation);
        await ctx.parallel(
          ctx.fade('clear', 0.45),
          ctx.shot({
            pose: [offsetFrom(p.snatchPoint, -.6, 1.55, 3.4), offsetFrom(p.snatchPoint, -.6, 1.48, 3.4)],
            look: raghu,
            aim: [0, 1.0, 0],
            lens: 32,
            duration: 3.4,
          }),
          raghu.moveTo(p.snatchPoint, { speed: 1.3, clip: 'walk' }),
        );
        await raghu.face(p.autoStand);

        await ctx.say('raghu', 'Naya shehar, nayi shuruwaat... Patna, ab Raghu aa gaya!', { voice: 'ch1_s5_raghu_03' });

        // Irony beat: pickpocket darts in, snatches the goggles, and bolts
        // Approach from Raghu's open side, clear of the suitcase. Keep the same
        // pair of glasses visible until the hand reaches the frame.
        await ctx.parallel(
          ctx.shot({
            pose: [offsetFrom(raghu, -2.05, 1.48, 1.48)],
            look: raghu, aim: [.13, 1.36, .21],
            lens: 38, duration: 1.05, blend: .25,
          }),
          pp.moveTo(offsetFrom(raghu, .30, 0, .40), { speed: 4.4, clip: 'run', face: raghu }),
        );
        const glasses = raghu.props.get('goggles');
        pp.play('interact', { loop: false, fade: .12 });
        for (const weight of [.28, .68, 1]) {
          pp.body.reach?.('Right', glasses, weight);
          await ctx.wait(weight === 1 ? .2 : .1);
        }
        pp.body.reach?.('Right', null);
        raghu.detach('goggles');
        pp.attach(glasses, 'RightHand', { mount: 'hand' });
        ctx.cue('snatch', { gain: 0.95 });
        ctx.cue('stinger', { gain: 0.85, at: 0.05 });
        ctx.cue('runSteps', { gain: 0.8, at: 0.1 });

        raghu.lookAt(pp).pose('shock');
        // Keep the escape running through Raghu's reaction and the station reveal.
        pp.moveTo(p.pickpocketFlee, { speed: 5.5, clip: 'sprint' })
          .then(() => pp.hide())
          .catch(handleSceneCancellation);
        await ctx.shot({
          pose: [offsetFrom(p.snatchPoint, -1.1, 1.52, 2.1)],
          look: raghu,
          aim: [0, 1.55, 0],
          lens: 58,
          duration: 1.9,
          blend: 0.15,
        });

        raghu.pose('shock', 0).pose('frown');
        await ctx.say('raghu', 'Arre—?! Mera chashma! ...Wah Patna, kya welcome diya hai!', { voice: 'ch1_s5_raghu_04' });

        raghu.pose('frown', 0);
        // Satellite rise over Patna Junction & the city
        raghu.lookAt(null);
        ctx.ambience('station', false, { fade: 2.0 });
        ctx.music('patnaReveal', true);
        await ctx.parallel(
          ctx.shot({
            pose: [p.revealCamera.from, p.revealCamera.to],
            look: [p.snatchPoint, p.revealCamera.look],
            lens: 26,
            toLens: 18,
            duration: 5.2,
            ease: 'inOut',
            blend: 0.8,
          }),
          (async () => {
            await ctx.wait(1.1);
            await ctx.title({ kicker: 'PATNA · BIHAR', text: 'Naya Shehar', sub: 'Apna Shehar, Apna Raaj', hindi: 'पटना · बिहार', duration: 3.8 });
          })(),
        );
      },
      end(ctx) {
        const p = ctx.places;
        ctx.ambience('station', false, { fade: 0.3 });
        ctx.music('off');
        const raghu = ctx.actor('raghu');
        raghu.pose('shock', 0).pose('frown', 0).detach('goggles');
        mountLuggage(raghu);
        raghu.place(p.snatchPoint);
        raghu.face(p.autoStand).catch(handleSceneCancellation);
        raghu.lookAt(null);
        ctx.actors?.get?.('teen')?.hide?.();
        const thief = ctx.actors?.get?.('pickpocket');
        thief?.body.reach?.('Right', null);
        thief?.detach('prop:goggles')?.userData.dispose?.();
        thief?.hide();
        ctx.actors?.get?.('hawker')?.hide?.();
      },
    },

    // -------------------------------------------------------------------------
    // Scene 6 — Prologue (playable): Walk to the auto stand and hire an auto
    // -------------------------------------------------------------------------
    {
      id: 'walkToAuto',
      set: null,
      hour: 7.55,
      weather: 'clear',
      grade: 'day',
      cast: ['raghu', 'autoDriver'],
      skippable: false,
      setup(ctx) {
        const p = ctx.places;
        ctx.prefetch([p.autoStand, ...p.autoRoute.slice(0, 6)]);
        const auto = ctx.vehicle('Auto', p.autoStand);
        const driver = ctx.actor('autoDriver');
        driver.seat(auto, 'driver', { clip: 'sitIdle' });
        const raghu = ctx.actor('raghu', p.snatchPoint);
        raghu.face(p.autoStand).catch(handleSceneCancellation);
        mountLuggage(raghu);
      },
      async run(ctx) {
        const p = ctx.places;
        ctx.ambience('street', true, { gain: 0.55, fade: 0.8 });
        await ctx.playable({
          mode: 'foot',
          at: { ...p.snatchPoint, yaw: Math.atan2(p.autoStand.x - p.snatchPoint.x, p.autoStand.z - p.snatchPoint.z) },
          marker: p.autoStand,
          radius: 3.2,
          objective: 'Station ke bahar auto stand jaao aur auto roko',
          action: { at: p.autoStand, radius: 3.2, key: 'KeyF', label: 'F · Hire auto' },
        });

        const raghu = ctx.actor('raghu');
        const auto = ctx.vehicle('Auto');
        raghu.face(auto).catch(handleSceneCancellation);
        await ctx.shot({
          pose: [offsetFrom(p.autoStand, 3.75, 1.85, 2.3)],
          look: [(raghu.x + auto.x) / 2, raghu.y + 1.15, (raghu.z + auto.z) / 2],
          lens: 25,
          duration: 0.8,
          blend: 0.4,
        });
        await ctx.say('raghu', 'Digha chaloge? Mama ji ke ghar.', { voice: 'ch1_s6_raghu_01' });
        await ctx.say('autoDriver', 'Baithiye bhaiya, seedha Digha pahucha dete hain!', { voice: 'ch1_s6_driver_01' });
      },
      end(ctx) {
        const p = ctx.places;
        const auto = ctx.vehicle('Auto', p.autoStand);
        ctx.actor('autoDriver').seat(auto, 'driver', { clip: 'sitIdle' });
        const raghu = ctx.actor('raghu');
        raghu.detach('suitcase'); raghu.detach('duffel');
        raghu.seat(auto, 'passenger', { clip: 'sitIdle' });
      },
    },

    // -------------------------------------------------------------------------
    // Scene 7 — Auto ride montage (skippable cinematic in real Patna traffic)
    // -------------------------------------------------------------------------
    {
      id: 'autoRide',
      set: null,
      hour: 8.05,
      weather: 'clear',
      grade: 'day',
      cast: ['raghu', 'autoDriver'],
      skippable: true,
      setup(ctx) {
        const p = ctx.places;
        const auto = ctx.vehicle('Auto', p.autoStand);
        ctx.actor('autoDriver').seat(auto, 'driver', { clip: 'sitIdle' });
        const raghu = ctx.actor('raghu');
        raghu.detach('suitcase'); raghu.detach('duffel');
        raghu.seat(auto, 'passenger', { clip: 'sitIdle' });
      },
      async run(ctx) {
        const p = ctx.places;
        const auto = ctx.vehicle('Auto');
        ctx.cue('autoStart', { gain: 0.85 });
        ctx.ambience('street', true, { gain: 0.78, fade: 0.6 });

        for (let i = 0; i < p.montageShots.length; i++) {
          const m = p.montageShots[i];
          const [x0, z0] = m.path[0], [x1, z1] = m.path[1] ?? m.path[0];
          const yaw = Math.atan2(x1 - x0, z1 - z0);
          ctx.prefetch(m.path.slice(0, 3));
          auto.place({ x: x0, z: z0, yaw });
          ctx.ui.objective?.(m.label);
          await ctx.parallel(
            i ? ctx.fade('clear', 0.28) : null,
            auto.drive(m.path.slice(1), { speed: 11.5, stop: i === p.montageShots.length - 1, follow: true }),
            ctx.shot({
              follow: auto,
              offset: i % 2 === 0 ? [3.6, 1.32, 5.4] : [-4.2, 1.4, 4.8],
              aim: m.lookOffset,
              lens: 32,
              duration: 3.4,
              blend: i === 0 ? 0.4 : 0.25,
            }),
          );
          if (i < p.montageShots.length - 1) {
            await ctx.fade('black', 0.28);
          }
        }
        ctx.ui.objective?.('');
      },
      end(ctx) {
        ctx.ui.objective?.('');
        const p = ctx.places;
        const auto = ctx.vehicle('Auto');
        auto.place(p.mamaHouse.autoDrop);
        const raghu = ctx.actor('raghu');
        raghu.unseat(p.mamaHouse.autoDrop);
        mountLuggage(raghu);
      },
    },

    // -------------------------------------------------------------------------
    // Scene 8 — Mama ji's House (Digha): cigarette, stairs, shout, side reveal, feet-touch, hug
    // -------------------------------------------------------------------------
    {
      id: 'mamaArrival',
      set: 'mamaHouse',
      hour: 8.2,
      weather: 'clear',
      grade: 'day',
      cast: ['raghu', 'mamaji'],
      skippable: true,
      setup(ctx) {
        const p = ctx.places;
        const s = ctx.set?.anchors;
        ctx.prefetch([p.mamaHouse]);
        // Park Mama ji's black Bullet in the yard
        ctx.vehicle('Bullet', s?.bulletPark ?? p.mamaHouse.bulletPark, { paint: 0x161618 });
        const auto = ctx.vehicle('Auto', s?.autoDrop ?? p.mamaHouse.autoDrop);
        ctx.actor('autoDriver').seat(auto, 'driver', { clip: 'sitIdle' });
        const raghu = ctx.actor('raghu', offsetFrom(auto, 1.15, 0, 0));
        raghu.face(s?.gate ?? p.mamaHouse.gate).catch(handleSceneCancellation);
        mountLuggage(raghu);
        const mamaji = ctx.actor('mamaji', s?.mamaStart ?? p.mamaHouse);
        mamaji.hide();
      },
      async run(ctx) {
        const s = ctx.set.anchors;
        const raghu = ctx.actor('raghu');
        const mamaji = ctx.actor('mamaji');
        const auto = ctx.vehicle('Auto');

        ctx.ambience('house', true, { gain: 0.65, fade: 0.8 });
        ctx.ambience('street', false, { fade: 1.0 });

        // Raghu pays fare & auto leaves
        await ctx.shot({
          pose: [offsetFrom(s.gate, -.66, 1.36, .84)],
          look: raghu,
          aim: [0, 1.05, 0],
          lens: 24,
          duration: 1.8,
          blend: 0,
        });
        await raghu.play('interact', { loop: false, hold: 0.6, then: 'idle' });
        const autoLeave = auto.drive([offsetFrom(s.autoDrop, 0, 0, 28)], { speed: 7, stop: false, follow: false }).catch(handleSceneCancellation);

        // Steps aside, lights a cigarette, takes a puff
        await ctx.parallel(
          raghu.moveTo(s.cigaretteSpot, { speed: 1.25, face: s.gate }),
          ctx.shot({
            pose: [offsetFrom(s.gate, .64, 1.35, -2.48)],
            look: [offsetFrom(s.cigaretteSpot, 0, .87, 0)],
            lens: 23,
            duration: 2.5,
            blend: .4,
          }),
        );
        // Leave both bags by the gate before greeting Mama.
        ctx.scene.bags = [];
        raghu.body.lowerBagsAt = raghu.body.time;
        await ctx.wait(.64);
        raghu.play('crouch', { fade: .62 });
        await ctx.wait(.86);
        raghu.body.lowerBagsAt = null;
        raghu.play('idle', { fade: .52 });
        for (const key of ['suitcase', 'duffel']) {
          const bag = raghu.props.get(key);
          if (!bag) continue;
          const floor = raghu.y;
          const world = raghu.group.parent;
          world.attach(bag);
          raghu.detach(key);
          world.add(bag);
          bag.rotation.set(0, raghu.yaw + (key === 'suitcase' ? Math.PI : 0), 0);
          bag.position.y = floor + (key === 'suitcase' ? bag.userData.groundOffset : .32);
          ctx.scene.bags.push(bag);
        }
        await ctx.wait(.5);
        const cig = raghu.attach('cigarette', 'RightHand');
        ctx.cue('lighter', { gain: 0.85 });
        await ctx.wait(0.45);
        raghu.attach(cig, 'Head', cig.userData.mounts.lips);
        cig.userData?.setEmber?.(1.0);
        ctx.cue('puff', { gain: 0.85 });
        await ctx.shot({
          pose: [offsetFrom(s.cigaretteSpot, 1.4, 1.52, 1.8)],
          look: raghu,
          aim: [0, 1.54, 0],
          lens: 52,
          dof: 1.2,
          duration: 2.0,
          blend: 0.3,
        });
        await ctx.say('raghu', 'Bas Mama, aa gaya aapka chahita bhanja.', { voice: 'ch1_s8_raghu_01' });

        // Call from the courtyard. Mama answers from the ground-floor doorway.
        raghu.detach(cig);
        ctx.cue('hum', { gain: 0.78 });
        await ctx.parallel(
          ctx.shot({
            pose: [s.camStairs],
            look: raghu,
            lens: 35,
            duration: 5.0,
            blend: 0.5,
          }),
          (async () => {
            await raghu.moveTo([s.gate, s.gateInside], { speed: 1.25, clip: 'walk', face: s.mamaDoor });
            await autoLeave;
            auto.pv.group.visible = false;
          })(),
        );

        await ctx.say('raghu', 'Arre koi toh mera luggage upar le aao!', { kind: 'shout', voice: 'ch1_s8_raghu_02' });

        // Mama ji shouts from off-screen inside
        await ctx.say('mamaji', 'Arre kaun hai subah subah? Kaun Raja ka bhanja aa gaya ab?', { kind: 'offscreen', voice: 'ch1_s8_mama_01' });

        // Raghu waits just inside the gate.
        mamaji.show(true).place(s.mamaDoor);
        await ctx.parallel(
          mamaji.moveTo(s.hugSpot, { speed: 1.15, clip: 'stroll', face: s.gate }),
          raghu.face(s.hugSpot),
          ctx.shot({
            pose: [s.camHug],
            look: mamaji,
            lens: 38,
            duration: 3.4,
            blend: 0.5,
          }),
        );

        // Side reveal + feet-touch (pranam)
        await raghu.moveTo(offsetFrom(s.hugSpot, 0.0, 0, 0.65), { speed: 1.35, face: mamaji });
        await mamaji.face(raghu);
        raghu.pose('warm', .88);
        mamaji.pose('warm', .85);
        await ctx.say('raghu', 'Surprise Mama ji! Pair laagu.', { voice: 'ch1_s8_raghu_03' });
        mamaji.pose('lookDown', .75);
        raghu.pose('pranam', 1);
        raghu.play('crouch', { loop: true, fade: 0.25 });
        await ctx.shot({
          pose: [offsetFrom(s.hugSpot, 2.75, .94, .15)],
          look: raghu,
          aim: [0, .5, .3],
          lens: 46,
          duration: 1.8,
          blend: 0.3,
        });
        mamaji.pose('lookDown', 0);
        raghu.pose('pranam', 0);
        raghu.play('idle', { fade: 0.3 });
        // Follow him back up before Mama speaks. The feet-touch framing crops both faces.
        await ctx.shot({
          pose: [s.camHug],
          look: [offsetFrom(s.hugSpot, 0, 1.42, 0.3)],
          lens: 38,
          duration: 0.45,
          blend: 0.45,
        });

        await ctx.say('mamaji', 'Arre Raghu?! Chhe saal baad seedha gate pe! Jeete raho beta!', { voice: 'ch1_s8_mama_02' });

        // Warm hug — framed tight at shoulder level
        // Open arms before contact, step shoulder-to-shoulder and keep faces parallel.
        raghu.pose('hug', .52);
        mamaji.pose('hug', .48);
        await raghu.moveTo(offsetFrom(s.hugSpot, .17, 0, .33), { speed: .62, keepFacing: true });
        await raghu.face(s.hugSpot.yaw + Math.PI);
        raghu.pose('hug', 1);
        await ctx.wait(.14);
        mamaji.pose('hug', 1);
        await ctx.shot({
          pose: [offsetFrom(s.hugSpot, 1.98, 1.49, 1.01)],
          look: [offsetFrom(s.hugSpot, 0, 1.38, 0.2)],
          lens: 55,
          dof: 1.3,
          duration: 2.3,
          blend: 0.35,
        });
        raghu.pose('hug', 0);
        mamaji.pose('hug', 0);
        await raghu.moveTo(offsetFrom(s.hugSpot, .04, 0, .68), { speed: .7, face: mamaji, keepFacing: true, clip: 'stroll' });

        await ctx.say('mamaji', 'Chalo andar chalo, haath-muh dho lo. Phir subah ki chai Marine Drive pe piyenge!', { voice: 'ch1_s8_mama_03' });
        await ctx.parallel(
          mamaji.moveTo(s.mamaDoor, { speed: 1.15, clip: 'stroll' }),
          raghu.moveTo(s.mamaStart, { speed: 1.15, clip: 'stroll' }),
        );
        await ctx.fade('black', 0.65);
      },
      end(ctx) {
        for (const bag of ctx.scene.bags || []) {
          bag.removeFromParent();
          bag.userData.dispose?.();
        }
        ctx.scene.bags = [];
        ctx.ambience('house', false, { fade: 0.3 });
        const raghu = ctx.actor('raghu');
        const mamaji = ctx.actor('mamaji');
        raghu.body.lowerBagsAt = null;
        mamaji.pose('lookDown', 0);
        raghu.pose('pranam', 0); raghu.pose('hug', 0);
        mamaji.pose('hug', 0);
        mamaji.pose('warm', 0); raghu.pose('warm', 0);
        raghu.detach('cigarette'); raghu.detach('suitcase'); raghu.detach('duffel');
        ctx.actors?.get?.('autoDriver')?.hide?.();
        if (ctx.vehicles?.has?.('Auto')) ctx.vehicle('Auto').pv.group.visible = false;
      },
    },

    // -------------------------------------------------------------------------
    // Scene 9 — 8:00 AM Bullet Ride (playable with Mama ji on the pillion)
    // -------------------------------------------------------------------------
    {
      id: 'bulletRide',
      set: 'mamaHouse',
      hour: 8.0,
      weather: 'clear',
      grade: 'day',
      cast: ['raghu', 'mamaji'],
      skippable: false,
      fadeIn: false,
      setup(ctx) {
        const p = ctx.places;
        const s = ctx.set?.anchors;
        const startYaw = Math.atan2(p.bulletRoute[1][0] - p.bulletRoute[0][0], p.bulletRoute[1][1] - p.bulletRoute[0][1]);
        // The auto drops off beside a flyover pier. Park the Bullet further
        // along the same lane so the chase camera clears the pier at rest.
        const startPose = { ...p.bulletGuide[0], yaw: startYaw };
        ctx.prefetch([startPose, p.chaiStall.park]);
        const bullet = ctx.vehicle('Bullet', startPose, { paint: 0x161618 });
        const raghu = ctx.actor('raghu', s?.gate ?? startPose);
        raghu.detach('suitcase'); raghu.detach('duffel');
        raghu.seat(bullet, 'driver', { clip: 'ride' });
        const mamaji = ctx.actor('mamaji', s?.gate ?? startPose);
        mamaji.show(true).seat(bullet, 'pillion', { clip: 'ride' });
      },
      async run(ctx) {
        const p = ctx.places;
        const bullet = ctx.vehicle('Bullet');
        const raghu = ctx.actor('raghu');
        const mamaji = ctx.actor('mamaji');

        ctx.cue('bulletStart', { gain: 0.9 });
        ctx.ambience('riverMorning', true, { gain: 0.5, fade: 1.5 });

        await ctx.parallel(
          ctx.fade('clear', 0.6),
          ctx.shot({
            pose: [offsetFrom(bullet, 2.8, 1.35, 3.2)],
            look: bullet,
            aim: [0, 1.05, 0],
            lens: 36,
            duration: 1.6,
            blend: 0.4,
          }),
        );
        await ctx.say('mamaji', 'Chalo bhanje, aaj tum Bullet chalao. Seedha Marine Drive chalte hain chai peene!', { voice: 'ch1_s9_mama_01' });

        await ctx.playable({
          mode: 'drive',
          vehicle: bullet,
          route: p.bulletGuide,
          marker: p.chaiStall.park,
          radius: 5,
          until: ({ near, car }) => near(p.chaiStall.park, 5) && Math.abs(car.y - p.chaiStall.park.y) < 2 && Math.abs(car.speed) < 1,
          objective: 'Mama ji ke saath Marine Drive jaao aur chai stall par Bullet roko',
        });

        // Disembark cleanly near the stall
        bullet.halt();
        raghu.unseat(offsetFrom(bullet, 1.2, 0, 0));
        mamaji.unseat(offsetFrom(bullet, -1.2, 0, 0));
        await ctx.playable({
          mode: 'foot',
          at: { x: raghu.x, y: raghu.y, z: raghu.z, yaw: p.chaiStall.yaw + Math.PI },
          marker: p.chaiStall.counter,
          radius: 2.5,
          objective: 'Mama ji ke saath chai stall tak jaao',
        });
      },
      end(ctx) {
        const p = ctx.places;
        const bullet = ctx.vehicle('Bullet');
        bullet.place(p.chaiStall.park);
        const raghu = ctx.actor('raghu');
        const mamaji = ctx.actor('mamaji');
        raghu.unseat(offsetFrom(p.chaiStall.park, -1.2, 0, 0));
        mamaji.unseat(offsetFrom(p.chaiStall.park, 1.2, 0, 0));
      },
    },

    // -------------------------------------------------------------------------
    // Scene 10 — Chapter ending over chai at Marine Drive
    // -------------------------------------------------------------------------
    {
      id: 'chaiEnding',
      set: 'chaiStall',
      hour: 8.2,
      weather: 'clear',
      grade: 'day',
      cast: ['raghu', 'mamaji', 'hawker'],
      skippable: true,
      setup(ctx) {
        const p = ctx.places;
        const s = ctx.set?.anchors;
        ctx.prefetch([p.chaiStall.counter]);
        ctx.vehicle('Bullet', s?.park ?? p.chaiStall.park, { paint: 0x161618 });
        const hawker = ctx.actor('hawker', s?.hawker ?? p.chaiStall.counter);
        hawker.play('interact');
        const raghu = ctx.actor('raghu', s?.raghuStand ?? p.chaiStall.counter);
        const mamaji = ctx.actor('mamaji', s?.mamaStand ?? p.chaiStall.counter);
        raghu.face(mamaji).catch(handleSceneCancellation);
        mamaji.face(raghu).catch(handleSceneCancellation);
      },
      async run(ctx) {
        const s = ctx.set.anchors;
        const raghu = ctx.actor('raghu');
        const mamaji = ctx.actor('mamaji');
        ctx.ambience('riverMorning', true, { gain: 0.72, fade: 0.8 });

        // Walk up from parked Bullet to the kulhad chai counter if not already there
        ctx.cue('chaiPour', { gain: 0.85 });
        raghu.attach('chaiCup', 'RightHand');
        mamaji.attach('chaiCup', 'RightHand');
        raghu.play('idle');
        mamaji.lookAt(raghu).pose('warm', .6).play('idle');

        await ctx.shot({
          pose: [s.camCounter, s.camPair],
          look: [s.pairFocus],
          lens: 40,
          duration: 3.4,
          blend: 0.5,
        });

        raghu.lookAt(mamaji).pose('warm', .7);
        await ctx.shot({ pose: [s.camRiver], look: mamaji, aim: [0, 1.36, .2], lens: 53, duration: .38, blend: .38 });
        await ctx.say('mamaji', 'Dekh Raghu... yeh shehar pehle thoda tedha lagta hai, par ek baar apna bana lo toh chhodta nahi.', { voice: 'ch1_s10_mama_01' });
        await ctx.shot({ pose: [s.camPair], look: [s.pairFocus], lens: 40, duration: .4, blend: .4 });
        mamaji.body.sip?.(.35);
        await ctx.say('raghu', 'Sahi bole Mama ji. Chashma gaya toh kya hua... nazar toh abhi bhi tez hai!', { voice: 'ch1_s10_raghu_01' });

        await ctx.parallel(
          ctx.shot({
            pose: [s.camPair, s.camWide, offsetFrom(s.camRiver, 1.5, 0.5, 1.5)],
            look: mamaji,
            lens: 28,
            toLens: 22,
            duration: 4.5,
            blend: 0.6,
          }),
          ctx.title({
            kicker: 'ACT 1 · PART 1',
            text: 'Naya Shehar',
            sub: 'Apna Shehar, Apna Raaj',
            hindi: 'अध्याय १ पूर्ण',
            duration: 4.0,
          }),
        );
        await ctx.fade('black', 1.0);
      },
      end(ctx) {
        ctx.ambience('riverMorning', false, { fade: 0.4 });
        ctx.music('off');
        for (const id of ['raghu', 'mamaji']) ctx.actor(id).lookAt(null).pose('warm', 0).detach('chaiCup')?.userData.dispose?.();
        ctx.actors?.get?.('hawker')?.hide?.();
      },
    },
  ],
};
